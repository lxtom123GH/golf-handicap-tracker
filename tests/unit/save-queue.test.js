import '../helpers/enable-save-repair.js';
import { beforeEach, expect, it, vi } from 'vitest';
import { AppState } from '../../src/state.js';
import { prepareSend, waitingSave, pruneRoundBackups, forgetRoundInMemory } from '../../src/persistence.js';

vi.mock('../../src/oncourse.js', () => ({}));

function start(uid, game) {
    AppState.currentUser = { uid };
    AppState.liveRoundGroups = [{ uid, scores: { 1: 4 } }];
    AppState.activeRoundId = game;
}
beforeEach(() => {
    vi.restoreAllMocks();
    forgetRoundInMemory();
    localStorage.clear();
    start('alex', 'round_1');
});

it('retains the full request across logout, replacement and backup pruning', () => {
    const rows = [{ round: { uid: 'alex', totalGross: 4 } }];
    prepareSend('round_1', 'alex', 9, [], rows);
    expect(Object.keys(localStorage).some(k => k.startsWith('round_backup_'))).toBe(true);
    AppState.activeRoundId = null;
    start('blake', 'round_2');
    pruneRoundBackups(0);
    expect(waitingSave('round_1', 'blake')).toBeNull();
    expect(waitingSave('round_1', 'alex')).toMatchObject({
        rows, snapshot: { roundOwnerUid: 'alex', liveRoundGroups: [{ uid: 'alex', scores: { 1: 4 } }] }
    });
});

it('can save the latest edit after space is freed without reloading', () => {
    const write = vi.spyOn(Object.getPrototypeOf(localStorage), 'setItem').mockImplementation(() => { throw Error('quota'); });
    vi.spyOn(window, 'alert').mockImplementation(() => {});
    AppState.liveRoundGroups = [{ uid: 'alex', scores: { 1: 10 } }];
    expect(() => prepareSend('round_1', 'alex', 9, [], [{}])).toThrow();
    write.mockRestore();
    prepareSend('round_1', 'alex', 9, [], [{}]);
    expect(waitingSave('round_1', 'alex').snapshot.liveRoundGroups[0].scores[1]).toBe(10);
});

it('separates blank and partial drafts and limits discovery and discard to the scorer', async () => {
    const { localDrafts, useLocalCard } = await import('../../src/persistence.js');
    AppState.liveRoundGroups = [...AppState.liveRoundGroups, { uid: 'sam', scores: {} }];
    prepareSend('round_1', 'alex', 9, AppState.liveRoundGroups, []);
    AppState.activeRoundId = null;
    const cards = localDrafts('alex');
    expect(cards.map(c => c.draftUid).sort()).toEqual(['alex', 'sam']);
    expect(localDrafts('sam')).toEqual([]);
    vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    await useLocalCard(cards[0], { discard: true });
    expect(localDrafts('alex')).toEqual(cards);
    await useLocalCard(cards[0], { discard: true });
    expect(localDrafts('alex')).toEqual(cards.slice(1));
});

it('keeps edited refusal scores through a switch and requires owner confirmation to discard', async () => {
    const { settleSend, useLocalCard, queuedSaves } = await import('../../src/persistence.js');
    const original = prepareSend('round_1', 'alex', 9, [], [{ round: { uid: 'alex' } }]);
    settleSend(original, false, false);
    AppState.liveRoundGroups = [{ uid: 'alex', scores: { 1: 6 } }];
    const [item] = queuedSaves('alex');
    expect(item.snapshot.liveRoundGroups).toEqual(AppState.liveRoundGroups);
    forgetRoundInMemory();
    vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    const discard = () => useLocalCard(item.snapshot, { refused: item, discard: true });
    AppState.currentUser = { uid: 'blake' };
    await discard();
    expect(window.confirm).not.toHaveBeenCalled();
    expect(queuedSaves('alex')).toEqual([item]);
    AppState.currentUser = { uid: 'alex' };
    await discard();
    expect(queuedSaves('alex')).toEqual([item]);
    await discard();
    expect(queuedSaves('alex')).toEqual([]);
    expect(localStorage.getItem('golf_round_state')).toBeNull();
});

it('ignores a stale refusal after a corrected send starts', async () => {
    const { settleSend } = await import('../../src/persistence.js');
    const send = () => prepareSend('round_1', 'alex', 9, [], [{ round: { uid: 'alex' } }]);
    const old = send();
    settleSend(old, false, false);
    const next = send();
    settleSend(old, false, false);
    expect(waitingSave('round_1', 'alex')).toMatchObject({ attempt: next.attempt, refused: false });
});

it('a full phone retains the typed scores until the separate copy is durable', async () => {
    const { settleSend, conflictingCards } = await import('../../src/persistence.js');
    const item = prepareSend('round_1', 'alex', 9, [], [{ round: { uid: 'alex' } }]);
    const settle = () => settleSend(item, true, false, [], [{ uid: 'alex', mismatch: 'different' }]);
    const write = localStorage.setItem.bind(localStorage);
    const full = vi.spyOn(Object.getPrototypeOf(localStorage), 'setItem').mockImplementation((key, data) => {
        if (key.startsWith('golf_conflict_')) throw new DOMException('full', 'QuotaExceededError');
        write(key, data);
    });
    expect(settle()).toBe(false);
    expect(waitingSave('round_1', 'alex').snapshot.liveRoundGroups).toEqual([{ uid: 'alex', scores: { 1: 4 } }]);
    expect(conflictingCards('alex')).toEqual([]);
    full.mockRestore();
    settle();
    expect(waitingSave('round_1', 'alex')).toBeNull();
    expect(conflictingCards('alex')[0].liveRoundGroups).toEqual([{ uid: 'alex', scores: { 1: 4 } }]);
});
