import { beforeEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

const save = vi.hoisted(() => vi.fn());
vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: {}, functions: {} }));
vi.mock('../../src/modules/score-input.js', () => ({ showToast: vi.fn() }));
vi.mock('firebase/firestore', () => ({
    doc: () => ({}), collection: vi.fn(), query: vi.fn(), where: vi.fn(), orderBy: vi.fn(),
    getDoc: async () => ({ exists: () => false }), getDocs: async () => [],
    onSnapshot: vi.fn(), setDoc: save
}));

const el = id => document.getElementById(id);
function pick(drill) {
    el('drill-select').value = drill;
    el('drill-select').dispatchEvent(new Event('change'));
}
let refuse, state;
beforeEach(async () => {
    vi.resetModules();
    const markup = new DOMParser().parseFromString(readFileSync('index.html', 'utf8'), 'text/html');
    document.body.replaceChildren(markup.getElementById('tab-practice'));
    state = (await import('../../src/state.js')).AppState;
    state.currentUser = { uid: 'player' };
    (await import('../../src/practice.js')).initPractice();
    save.mockImplementationOnce(() => new Promise((_, reject) => {
        refuse = async () => {
            reject({ code: 'permission-denied' });
            await Promise.resolve();
            await Promise.resolve();
        };
    }));
    pick('putting_9');
    el('drill-input-putts_1').value = '3';
    el('drill-input-putts_2').value = '6';
    el('drill-input-putts_2').dispatchEvent(new Event('input'));
    el('btn-save-practice').click();
    expect(el('drill-select').value).toBe('');
});

it('restores the refused drill and its score for the same player', async () => {
    await refuse();
    expect(el('drill-select').value).toBe('putting_9');
    expect(el('practice-form-container').classList.contains('hidden')).toBe(false);
    expect(el('drill-input-putts_1').value).toBe('3');
    expect(el('drill-input-putts_2').value).toBe('6');
    expect(el('drill-live-total').textContent).toBe('15');
    expect(el('practice-save-error').classList.contains('hidden')).toBe(false);
    pick('bunker_game');
    expect(el('practice-save-error').classList.contains('hidden')).toBe(true);
});

it('leaves a newer draft alone', async () => {
    pick('bunker_game');
    el('drill-input-holed').value = '2';
    await refuse();
    expect(el('drill-select').value).toBe('bunker_game');
    expect(el('drill-input-holed').value).toBe('2');
});

it('does not reopen an older drill after a subsequent save', async () => {
    save.mockResolvedValueOnce();
    pick('bunker_game');
    el('drill-input-holed').value = '1';
    el('btn-save-practice').click();
    await refuse();
    expect(el('drill-select').value).toBe('');
});

it('does not restore counts against a changed date', async () => {
    el('drill-date').value = '2020-12-01';
    await refuse();
    expect(el('drill-select').value).toBe('');
});

it('does not restore a previous player’s counts', async () => {
    state.currentUser = { uid: 'other' };
    await refuse();
    expect(el('drill-select').value).toBe('');
});
