import { describe, expect, it } from 'vitest';
import { computeMatchPlay, computeNassau } from '../../src/side-games.js';

const nine = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const eighteen = [...nine, 10, 11, 12, 13, 14, 15, 16, 17, 18];
const player = (name, dailyHandicap, scores = { 1: 4 }) =>
    Object.freeze({ uid: name, name, dailyHandicap, scores: Object.freeze(scores) });

describe('singles Match Play off the lower Daily Handicap', () => {
    it('+2 v 7 gives Sam the ninth shot at rank 9, with none given back at 18', () => {
        const index = [9, 18, ...eighteen.filter(i => i !== 9 && i !== 18)];
        const tied = { 1: 4, 2: 4 };
        const result = computeMatchPlay(player('Jo', -2, tied), player('Sam', 7, tied), 18, index);
        expect(result).toMatchObject({ statusText: 'Sam 1 UP thru 2', shots: 9, recipientName: 'Sam', usesMatchIndex: false });
        expect(computeMatchPlay(player('Jo', -2), player('Sam', 7), 18, index).statusText)
            .toBe('Sam 1 UP thru 1');
    });

    it('+2 v +5 gives Jo three shots, starting at rank 1', () => {
        const r = computeMatchPlay(player('Jo', -2), player('Sam', -5), 18, eighteen);
        expect(r).toMatchObject({ shots: 3, recipientName: 'Jo', statusText: 'Jo 1 UP thru 1' });
    });

    it('equal handicaps play level', () => {
        const r = computeMatchPlay(player('Jo', 8), player('Sam', 8), 9, nine);
        expect(r).toMatchObject({ shots: 0, recipientName: null, statusText: 'All square thru 1' });
    });

    it.each([
        [0.7, 8.7, 'Sam'],
        [8.7, 0.7, 'Jo'],
        [-8.7, -0.7, 'Sam'],
        [-2.7, 5.3, 'Sam'],
    ])('%s v %s gives %s the eighth shot at rank 8', (a, b, recipientName) => {
        const index = [8, ...eighteen.filter(rank => rank !== 8)];
        const result = computeMatchPlay(player('Jo', a), player('Sam', b), 18, index);
        expect(result).toMatchObject({ shots: 8, recipientName, statusText: `${recipientName} 1 UP thru 1` });
    });

    it('keeps a 6.8 difference at six shots, with no shot at rank 7', () => {
        const index = [7, ...nine.filter(rank => rank !== 7)];
        const result = computeMatchPlay(player('Jo', 4.4), player('Sam', 11.2), 9, index);
        expect(result).toMatchObject({ shots: 6, recipientName: 'Sam', statusText: 'All square thru 1' });
    });

    it('awards every whole difference for tenths from -10 to 54 in either order', () => {
        // Use integer tenths so floating-point subtraction cannot exclude a failing pair.
        for (let a = -100; a <= 540; a++) {
            for (let b = -100; b <= 540; b++) {
                const gap = Math.abs(a - b);
                if (gap % 10 !== 0) continue;
                const result = computeMatchPlay(player('Jo', a / 10), player('Sam', b / 10), 18, eighteen);
                expect(result.shots, `${a / 10} v ${b / 10}`).toBe(gap / 10);
            }
        }
    });

    it.each([[20, eighteen, 24], [11, nine, 15]])(
        'wraps at the chart length for a difference of %i', (shots, chart, high) => {
            // Two shots at ranks 1 and 2, then one at rank 3. Nets 3, 4, 4 vs three 4s.
            const a = player('Jo', 4, { 1: 4, 2: 4, 3: 4 });
            const b = player('Sam', high, { 1: 5, 2: 6, 3: 5 });
            expect(computeMatchPlay(a, b, chart.length, chart)).toMatchObject({ shots, statusText: 'Sam 1 UP thru 3' });
        });

    it('starts on hole 10 and uses its rank, then stops at the first blank', () => {
        const order = [...eighteen.slice(9), ...nine];
        const a = player('Jo', 3, { 10: 4, 11: 4, 12: 4 });
        const b = player('Sam', 12, { 10: 4, 12: 6 });
        expect(computeMatchPlay(a, b, 18, eighteen, 18, order).statusText).toBe('All square thru 1');
    });

    it('finishes after nine but keeps the 18-hole allocation scale', () => {
        const index = [1, 12, 3, 14, 5, 16, 7, 18, 9, 2, 4, 6, 8, 10, 11, 13, 15, 17];
        const a = { ...player('Jo', 4, Object.fromEntries(nine.map(h => [h, 4]))), dailyHandicapHoles: 18 };
        const b = player('Sam', 15, { 1: 5, 2: 4, 3: 5, 4: 4, 5: 5, 6: 4, 7: 5, 8: 4, 9: 5 });
        expect(computeMatchPlay(a, b, 9, index)).toMatchObject({ shots: 5, thru: 9, statusText: 'Match halved' });
    });

    it.each([[9, nine], [18, eighteen]])('uses a supplied Match Index over %i holes', (holes, ranks) => {
        const a = player('Jo', 4);
        const b = player('Sam', 5);
        const card = [2, 1, ...ranks.slice(2)];
        expect(computeMatchPlay(a, b, holes, card)).toMatchObject({ usesMatchIndex: false, leaderUid: null });
        expect(computeMatchPlay(a, b, holes, card, holes, null, ranks))
            .toMatchObject({ usesMatchIndex: true, shots: 1, statusText: 'Sam 1 UP thru 1' });
    });

    it('uses one complete index and never splices missing or duplicate ranks', () => {
        const a = player('Jo', 4);
        const b = player('Sam', 5);
        expect(computeMatchPlay(a, b, 9, null, 9, null, nine)).toMatchObject({ usesMatchIndex: true, leaderUid: 'Sam' });
        for (const incomplete of [[2], [2, ...nine.slice(1)]]) {
            expect(computeMatchPlay(a, b, 9, nine, 9, null, incomplete))
                .toMatchObject({ usesMatchIndex: false, leaderUid: 'Sam' });
        }
    });

    it('settles nothing without both handicaps or without an index', () => {
        const b = player('Sam', 7);
        expect(computeMatchPlay(player('Jo', null), b, 9, nine).unavailable).toContain('Daily Handicap');
        expect(computeMatchPlay(player('Jo', 0), b, 9, []).unavailable).toContain('no stroke index');
    });

    it('closes out singles 5&4 while the full-handicap Nassau bet stays open', () => {
        const tied = { 1: 4, 2: 4, 3: 4, 4: 4, 5: 4, 6: 4 };
        const a = player('Jo', 6, tied);
        const b = player('Sam', 12, tied);
        expect(computeMatchPlay(a, b, 9, nine)).toMatchObject({ closed: true, statusText: 'Sam wins 5&4' });
        expect(computeNassau(a, b, 9, nine).front.statusText).toBe('Sam 3 UP thru 6');
    });
});
