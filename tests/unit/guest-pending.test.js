// A guest write is not acknowledged until the server has it, so "Add guest" can
// finish long after the golfer has moved on. It must never change a live card.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AppState } from '../../src/state.js';
import { bindAddGuest } from '../../src/modules/event-binders.js';
import { UI } from '../../src/ui.js';

const mocks = vi.hoisted(() => ({ createGuest: vi.fn() }));
vi.mock('../../src/firebase-config.js', () => ({ auth: {}, db: {}, functions: {} }));
vi.mock('../../src/guests.js', async importOriginal => ({
    ...await importOriginal(), createGuest: mocks.createGuest,
}));

const host = { uid: 'me', name: 'Me', scores: {} };
let saving;

beforeEach(() => {
    AppState.currentUser = { uid: 'me' };
    AppState.activeRoundId = null;
    AppState.liveRoundGroups = [host];
    document.body.innerHTML = `
        <input id="oc-guest-name" value="Sam">
        <button id="btn-oc-add-guest">Add guest</button>
        <p id="oc-guest-note" class="hidden"></p>
        <select id="players"></select>`;
    UI.ocPlayerSelect = document.getElementById('players');
    saving = Promise.withResolvers();
    mocks.createGuest.mockReset().mockReturnValue(saving.promise);
    vi.stubGlobal('alert', vi.fn());
    bindAddGuest();
});

afterEach(() => {
    AppState.activeRoundId = null;
    vi.unstubAllGlobals();
    localStorage.clear();
});

const button = () => document.getElementById('btn-oc-add-guest');
const names = () => AppState.liveRoundGroups.map(p => p.name);
const pickable = () => [...UI.ocPlayerSelect.options].map(o => o.textContent);

async function addThen(meanwhile) {
    button().click();
    await vi.waitFor(() => expect(mocks.createGuest).toHaveBeenCalledWith('Sam'));
    meanwhile();
    saving.resolve({ uid: 'guest_sam', name: 'Sam' });
    await vi.waitFor(() => expect(button().disabled).toBe(false));
}

it('adds the guest to the group during setup', async () => {
    await addThen(() => {});
    expect(names()).toEqual(['Me', 'Sam']);
    expect(pickable()).toEqual(['Sam (guest)']);
    expect(globalThis.alert).not.toHaveBeenCalled();
});

it.each([
    ['a round started', () => { AppState.activeRoundId = 'round_1'; }],
    ['the round was abandoned', () => {
        AppState.activeRoundId = 'round_1';
        AppState.activeRoundId = null;
    }],
    ['the round was abandoned and another started', () => {
        AppState.activeRoundId = 'round_1';
        AppState.activeRoundId = null;
        AppState.activeRoundId = 'round_2';
    }],
])('saves the guest but leaves the card alone when %s', async (_, meanwhile) => {
    await addThen(meanwhile);
    expect(names()).toEqual(['Me']);
    expect(pickable()).toEqual(['Sam (guest)']);
    expect(globalThis.alert).toHaveBeenCalledExactlyOnceWith(
        expect.stringMatching(/^Sam was saved as a guest but not added to this round\./));
    expect(document.getElementById('oc-guest-name').value).toBe('');
});

it('keeps the guest away from another account', async () => {
    await addThen(() => { AppState.currentUser = { uid: 'someone-else' }; });
    expect(names()).toEqual(['Me']);
    expect(pickable()).toEqual([]);
    expect(globalThis.alert).toHaveBeenCalledExactlyOnceWith(
        expect.stringMatching(/saved under the previous account and was not added to this round/));
});
