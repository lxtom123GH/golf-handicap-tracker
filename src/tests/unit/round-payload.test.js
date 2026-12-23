import { expect, it, vi } from 'vitest';
import { serverTimestamp, updateDoc } from 'firebase/firestore';
import { buildOnCourseRound, safeSerialize } from '../../oncourse-round.js';
import { saveRoundAudio, saveRoundSummary, toggleRoundCounting } from '../../round-edits.js';
import { countCountingHoles, countPerformanceRounds } from '../../round-validity.js';
import { normalizeRoundDoc } from '../../state.js';

vi.mock('../../firebase-config.js', () => ({ db: {}, auth: {} }));
vi.mock('firebase/firestore', () => ({ serverTimestamp: vi.fn(), updateDoc: vi.fn() }));

function nine(overrides = {}) {
    return buildOnCourseRound({
        p: { uid: 'player', dailyHandicap: 0 }, myUid: 'player',
        holeScores: Array.from({ length: 9 }, (_, i) => ({ h: i + 1, gross: 4 })),
        sideGameData: { sideGame: 'bbb', bbbAwards: {
            1: { bingo: 'guest_one', bango: 'player' }, 2: { bongo: 'player' },
        } },
        courseName: 'Test Links', trackingMode: 'simple', roundDate: '2026-09-11',
        cr: 35.5, sr: 120, par: 36, pHoles: 9, adjustedGross: 36, counting: true,
        totalGross: 36, totalStableford: 18, sumPutts: 15, sumGIR: 0, sumFwy: 0,
        ...overrides,
    });
}

it('keeps the local day, player awards and recorded zeroes through a nine-hole round trip', () => {
    const payload = nine();
    expect(payload).not.toHaveProperty('guestOwnerUid');
    const round = normalizeRoundDoc(payload);
    expect(round).toMatchObject({
        date: new Date(2026, 8, 11), course: 'Test Links (9H)', courseName: 'Test Links',
        rating: 35.5, slope: 120, dailyHandicap: 0, totalStableford: 18,
        stats: { putts: 15, gir: 0, fwy: 0 },
    });
    expect(round.bbbAwards).toEqual({ 1: { bango: 'player' }, 2: { bongo: 'player' } });
    expect(countCountingHoles([round])).toBe(9);
    expect(countPerformanceRounds([round])).toBe(1);
});

it('retains gross for a blocked guest card but excludes it from handicap and performance', () => {
    const timestamp = Symbol('server time');
    serverTimestamp.mockReturnValueOnce(timestamp);
    const round = nine({
        p: { uid: 'guest_one', dailyHandicap: null }, roundDate: '',
        blockedReason: 'no handicap', notCountingReason: 'no handicap',
    });
    expect(round.date).toBe(timestamp);
    expect(round).toMatchObject({
        guestOwnerUid: 'player', uid: 'guest_one', totalGross: 36, totalStableford: null,
        notCounting: true, notCountingReason: 'no handicap',
    });
    expect(round.bbbAwards).toEqual({ 1: { bingo: 'guest_one' } });
    expect(countCountingHoles([round])).toBe(0);
    expect(countPerformanceRounds([round])).toBe(0);
});

it('takes a detached snapshot without DOM, callbacks or undefined values', () => {
    const hole = { gross: 4, note: undefined, button: document.createElement('button'), onSave() {} };
    const copy = safeSerialize([hole]);
    hole.gross = 6;
    expect(copy).toStrictEqual([{ gross: 4, note: null }]);
});

it('patches only the edited fields and propagates a refused write to the caller', async () => {
    const ref = { id: 'round' };
    await toggleRoundCounting(ref, false);
    await toggleRoundCounting(ref, true);
    await saveRoundAudio(ref, 'clip');
    updateDoc.mockRejectedValueOnce(new Error('offline'));
    await expect(saveRoundSummary(ref, 'summary')).rejects.toThrow('offline');
    expect(updateDoc.mock.calls).toEqual([
        [ref, { notCounting: true }], [ref, { notCounting: false }],
        [ref, { audioUrl: 'clip' }], [ref, { aiSummary: 'summary' }],
    ]);
});
