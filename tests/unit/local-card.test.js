import '../helpers/enable-save-repair.js';
import { beforeEach, expect, it, vi } from 'vitest';
import { AppState } from '../../src/state.js';
import {
    prepareSend, waitingSave, settleSend, forgetRoundInMemory,
    useLocalCard, localDrafts, loadRoundState
} from '../../src/persistence.js';
import { readRoundSnapshot } from '../../src/round-snapshot.js';

vi.mock('../../src/oncourse.js', () => ({
    loadHole: vi.fn(), resumeGpsIfWasOn: vi.fn(), resumeGroupSave: vi.fn()
}));

const game = 'round_7';
const owner = 'alex';
const groups = score => [{ uid: 'sam', scores: { 1: score } }];
const rows = [{ round: { uid: 'sam' } }];
const edit = score => { AppState.liveRoundGroups = groups(score); };

beforeEach(() => {
    vi.restoreAllMocks();
    forgetRoundInMemory();
    localStorage.clear();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    vi.spyOn(window, 'alert').mockImplementation(() => {});
    AppState.currentUser = { uid: owner };
    edit(4);
    AppState.activeRoundId = game;
});

function protect(kind) {
    if (kind === 'refusal') {
        const refused = prepareSend(game, owner, 9, [], rows);
        settleSend(refused, false, false);
        return { card: refused.snapshot, refused, key: 'golf_sending_round_7_alex' };
    }
    prepareSend(game, owner, 9, AppState.liveRoundGroups, []);
    return { card: localDrafts(owner)[0], key: Object.keys(localStorage).find(k => k.startsWith('golf_draft_')) };
}

function changeInOtherTab(key) {
    const item = JSON.parse(localStorage.getItem(key));
    const card = item.snapshot || item;
    card.liveRoundGroups = groups(6);
    localStorage.setItem(key, JSON.stringify(item));
    return card;
}

for (const kind of ['refusal', 'draft']) {
    it('opens the newest ' + kind + ' even from an older button', async () => {
        const { card, refused, key } = protect(kind);
        forgetRoundInMemory();
        changeInOtherTab(key);
        await useLocalCard(card, { refused });
        expect(AppState.liveRoundGroups).toEqual(groups(6));
        expect(readRoundSnapshot().liveRoundGroups).toEqual(groups(6));
    });

    it('blocks an older ' + kind + ' editor and preserves both scores across reload', async () => {
        const { card, refused, key } = protect(kind);
        forgetRoundInMemory();
        await useLocalCard(card, { refused });
        const newer = changeInOtherTab(key);
        localStorage.setItem('golf_round_state', JSON.stringify(newer));
        edit(8);
        expect(window.alert).toHaveBeenCalledWith(expect.stringMatching(/another tab/i));
        expect(() => prepareSend(game, owner, 9, [], rows)).toThrow();
        window.dispatchEvent(new Event('pagehide'));
        forgetRoundInMemory();
        expect(loadRoundState(owner)).toBe(true);
        expect(AppState.liveRoundGroups).toEqual(groups(6));
        const item = JSON.parse(localStorage.getItem(key));
        expect((item.snapshot || item).liveRoundGroups).toEqual(groups(6));
        const { conflictingCards } = await import('../../src/persistence.js');
        expect(conflictingCards(owner)).toMatchObject([{ activeRoundId: game, liveRoundGroups: groups(8) }]);
        expect(conflictingCards('blake')).toEqual([]);
    });
}

it('protects each reopened draft edit through reload and replacement by Blake', async () => {
    const { card } = protect('draft');
    forgetRoundInMemory();
    await useLocalCard(card);
    for (const score of [5, 7]) {
        edit(score);
        expect(localDrafts(owner)[0].liveRoundGroups).toEqual(groups(score));
        forgetRoundInMemory();
        expect(loadRoundState(owner)).toBe(true);
    }
    forgetRoundInMemory();
    AppState.currentUser = { uid: 'blake' };
    expect(localDrafts('blake')).toEqual([]);
    const { confirmRoundStart } = await import('../../src/round-snapshot.js');
    expect(confirmRoundStart('round_8')).toBe(true);
    AppState.activeRoundId = 'round_8';
    AppState.activeRoundId = null;
    expect(localDrafts(owner)[0].liveRoundGroups).toEqual(groups(7));
});

it('Discard refused card leaves another golfer’s active scores intact', async () => {
    const { card, refused } = protect('refusal');
    forgetRoundInMemory();
    const blake = { ...card, roundOwnerUid: 'blake', activeRoundId: 'round_8', liveRoundGroups: groups(9) };
    localStorage.setItem('golf_round_state', JSON.stringify(blake));
    await useLocalCard(card, { refused, discard: true });
    expect(waitingSave(game, owner)).toBeNull();
    expect(readRoundSnapshot()).toEqual(blake);
});

it('discarding a refusal removes its hidden draft copies too', async () => {
    const { card, refused } = protect('refusal');
    const shadow = { ...card, draftUid: 'sam' };
    localStorage.setItem('golf_draft_' + JSON.stringify([game, owner, 'sam']), JSON.stringify(shadow));
    forgetRoundInMemory();
    await useLocalCard(card, { refused, discard: true });
    expect(waitingSave(game, owner)).toBeNull();
    expect(localDrafts(owner)).toEqual([]);
});

it.each(['draft', 'refusal'])('restores the latest %s if only the protected edit fit', async kind => {
    const { card, key, refused } = protect(kind);
    forgetRoundInMemory();
    await useLocalCard(card, { refused });
    const write = localStorage.setItem.bind(localStorage);
    const storage = vi.spyOn(Object.getPrototypeOf(localStorage), 'setItem').mockImplementation((k, value) => {
        if (k === 'golf_round_state') throw new DOMException('Full', 'QuotaExceededError');
        write(k, value);
    });
    edit(10);
    expect(readRoundSnapshot().liveRoundGroups).toEqual(groups(4));
    const latest = JSON.parse(localStorage.getItem(key));
    expect((latest.snapshot || latest).liveRoundGroups).toEqual(groups(10));
    storage.mockRestore();
    forgetRoundInMemory();
    expect(loadRoundState(owner)).toBe(true);
    expect(AppState.liveRoundGroups).toEqual(groups(10));
    edit(11);
    expect(window.alert).not.toHaveBeenCalledWith(expect.stringMatching(/another tab/i));
    expect(readRoundSnapshot().liveRoundGroups).toEqual(groups(11));
});

it('does not blame another tab if storage cannot be read during Save', async () => {
    const { conflictMessage } = await import('../../src/persistence.js');
    const storage = vi.spyOn(Object.getPrototypeOf(localStorage), 'getItem').mockImplementation(() => {
        throw new DOMException('Unavailable', 'SecurityError');
    });
    expect(conflictMessage()).toMatch(/Check device storage/);
    storage.mockRestore();
    expect(conflictMessage()).toBe('');
    expect(readRoundSnapshot().liveRoundGroups).toEqual(groups(4));
});

it.each([false, true])('protects a new game even after loss of its lock (restored %s)', async restored => {
    if (restored) {
        forgetRoundInMemory();
        expect(loadRoundState(owner)).toBe(true);
    }
    const newer = changeInOtherTab('golf_round_state');
    edit(8);
    expect(readRoundSnapshot()).toEqual(newer);
    expect(window.alert).toHaveBeenCalledWith(expect.stringMatching(/another tab/i));
    expect(() => prepareSend(game, owner, 9, [], rows)).toThrow(/another tab/i);
    const { conflictingCards } = await import('../../src/persistence.js');
    expect(conflictingCards(owner)).toMatchObject([{ liveRoundGroups: groups(8) }]);
    AppState.liveRoundGroups = [];
    AppState.activeRoundId = null;
    expect(readRoundSnapshot()).toEqual(newer);
    expect(waitingSave(game, owner)).toBeNull();
});

it('closing a stale editor does not clear the newer active slot', async () => {
    const { key } = protect('refusal');
    const newer = changeInOtherTab(key);
    localStorage.setItem('golf_round_state', JSON.stringify(newer));
    AppState.liveRoundGroups = [];
    AppState.activeRoundId = null;
    expect(readRoundSnapshot()).toEqual(newer);
});

it('will not discard from a button drawn before another tab edited the draft', async () => {
    const { key, card } = protect('draft');
    forgetRoundInMemory();
    const newer = changeInOtherTab(key);
    await useLocalCard(card, { discard: true });
    expect(window.confirm).not.toHaveBeenCalled();
    expect(localDrafts(owner)).toEqual([newer]);
});

it('rechecks a draft changed while the discard question was open', async () => {
    const { key, card } = protect('draft');
    forgetRoundInMemory();
    window.confirm.mockImplementationOnce(() => {
        changeInOtherTab(key);
        return true;
    });
    await useLocalCard(card, { discard: true });
    expect(localDrafts(owner)).toMatchObject([{ liveRoundGroups: groups(6) }]);
});

it('updates the separate copy on every conflicting edit', async () => {
    const { key } = protect('refusal');
    changeInOtherTab(key);
    const { conflictingCards } = await import('../../src/persistence.js');
    for (const score of [7, 8, 9]) {
        edit(score);
        expect(conflictingCards(owner).map(card => card.liveRoundGroups)).toEqual([groups(score)]);
    }
    expect(waitingSave(game, owner).snapshot.liveRoundGroups).toEqual(groups(6));
});

it.each(['open', 'list'])('discarding a draft from the %s view leaves no active card to restore', async view => {
    const { discardDraft } = await import('../../src/persistence.js');
    const { card } = protect('draft');
    forgetRoundInMemory();
    await useLocalCard(card);
    if (view === 'open') {
        expect(discardDraft(game, owner, card.draftUid)).toBe(true);
        AppState.liveRoundGroups = [];
        AppState.activeRoundId = null;
    } else {
        forgetRoundInMemory();
        await useLocalCard(card, { discard: true });
    }
    expect(localDrafts(owner)).toEqual([]);
    expect(readRoundSnapshot()).toBeNull();
    expect(loadRoundState(owner)).toBe(false);
});

it('a late individual refusal cannot mark a newer attempt on the same game', async () => {
    const { recordPlayerRefusal } = await import('../../src/persistence.js');
    const { refused } = protect('refusal');
    edit(6);
    const fresh = prepareSend(game, owner, 9, [], rows);
    recordPlayerRefusal(refused, 0);
    expect(waitingSave(game, owner)).toEqual(JSON.parse(JSON.stringify(fresh)));
    recordPlayerRefusal(fresh, 0);
    expect(waitingSave(game, owner).blocked).toBe('2');
});

it.each(['refusal', 'draft'])('rejects another owner’s protected %s on restore', async kind => {
    const { card, refused, key } = protect(kind);
    forgetRoundInMemory();
    await useLocalCard(card, { refused });
    forgetRoundInMemory();
    const item = JSON.parse(localStorage.getItem(key));
    const other = { ...card, roundOwnerUid: 'blake', liveRoundGroups: groups(9) };
    localStorage.setItem(key, JSON.stringify(refused ? { ...item, snapshot: other } : other));
    expect(loadRoundState(owner)).toBe(true);
    expect(AppState.liveRoundGroups).toEqual(groups(4));
    expect(readRoundSnapshot().roundOwnerUid).toBe(owner);
});
