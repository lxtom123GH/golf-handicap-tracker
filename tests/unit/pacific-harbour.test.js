/**
 * Pacific Harbour: the men's 18-hole cards as published on Golf Australia's
 * venue page (https://golf.com.au/venue/pacific-harbour-golf-and-country-club,
 * read back tee by tee on 30 Dec 2026). A wrong rating, par or stroke index
 * here changes Stableford points and the handicap, so each value is pinned.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: {}, functions: {} }));
vi.mock('firebase/firestore', () => ({
    collection: vi.fn(), query: vi.fn(), where: vi.fn(), orderBy: vi.fn(),
    onSnapshot: vi.fn(), addDoc: vi.fn(), serverTimestamp: vi.fn(), setDoc: vi.fn(),
    doc: vi.fn(), updateDoc: vi.fn(), getDoc: vi.fn(), getDocs: vi.fn(),
    writeBatch: vi.fn(), deleteDoc: vi.fn()
}));
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));
vi.mock('chart.js/auto', () => ({ default: vi.fn() }));
vi.mock('../../src/notifications.js', () => ({ initNotifications: vi.fn() }));

import { COURSE_DATA, holesForCourse, getStrokeIndex, isRatableTee } from '../../src/course-data.js';
import { calculateHoleStableford } from '../../src/whs.js';
import { AppState } from '../../src/state.js';
import { applyRoundTypeToCourseList } from '../../src/modules/event-binders.js';

const NAME = 'Pacific Harbour Golf and Country Club';
const COURSE = COURSE_DATA[NAME];
const sum = list => list.reduce((a, b) => a + b, 0);
const PARS = [5, 4, 5, 3, 4, 4, 3, 4, 4, 4, 5, 4, 3, 5, 4, 4, 3, 4];

const CARDS = [
    ['Black (Men)', 74, 138, 72, 6344, PARS,
        [15, 11, 3, 17, 1, 12, 16, 10, 6, 8, 9, 13, 18, 7, 5, 14, 4, 2]],
    ['Gold (Men)', 73, 131, 72, 5993, PARS,
        [15, 14, 11, 16, 3, 7, 17, 9, 4, 6, 8, 10, 18, 13, 1, 12, 5, 2]],
    ['Grey (Men)', 70, 128, 72, 5680, PARS,
        [18, 10, 12, 16, 4, 8, 14, 6, 2, 7, 9, 11, 17, 13, 3, 15, 5, 1]],
    ['Jade (Men)', 69, 126, 72, 5195, PARS,
        [15, 14, 11, 16, 3, 7, 17, 9, 4, 6, 8, 10, 18, 13, 1, 12, 5, 2]],
    ['Par 3 (Men)', 54, 89, 54, 1812, Array(18).fill(3),
        [7, 17, 3, 1, 12, 15, 10, 11, 6, 14, 18, 4, 5, 8, 9, 13, 2, 16]]
];

describe('Pacific Harbour course data', () => {
    it('has exactly the five published men\'s tees: no women\'s or nine-hole figures', () => {
        expect(Object.keys(COURSE)).toEqual(CARDS.map(card => card[0]));
        expect(Object.keys(COURSE_DATA).filter(name => /pacific harbour/i.test(name))).toEqual([NAME]);
        expect(holesForCourse(NAME)).toBe(18);
    });

    it.each(CARDS)('%s matches the published card', (tee, rating, slope, par, metres, pars, strokeIndex) => {
        const data = COURSE[tee];
        expect([data.rating, data.slope, data.par]).toEqual([rating, slope, par]);
        expect(data.pars).toEqual(pars);
        expect(sum(data.pars)).toBe(par);
        expect(data.lengths).toHaveLength(18);
        expect(sum(data.lengths)).toBe(metres);
        expect(data.strokeIndex).toEqual(strokeIndex);
        expect([...data.strokeIndex].sort((a, b) => a - b)).toEqual(Array.from({ length: 18 }, (_, i) => i + 1));
        expect(getStrokeIndex(data, 18)).toEqual(strokeIndex);
        expect(data.physicalHoles).toEqual(Array.from({ length: 18 }, (_, i) => i + 1));
        expect(isRatableTee(data)).toBe(true);
    });

    it('keeps the Gold lengths the club page and Golf Australia agree on, including 359 m on hole 5', () => {
        expect(COURSE['Gold (Men)'].lengths).toEqual(
            [487, 307, 465, 161, 359, 352, 137, 320, 351, 345, 511, 311, 132, 471, 380, 331, 189, 384]);
    });

    it('gives a one-stroke golfer on Gold the stroke on hole 15 only', () => {
        const { pars, strokeIndex } = COURSE['Gold (Men)'];
        const points = pars.map((par, i) => calculateHoleStableford(par, par, strokeIndex[i], 1));
        expect(points).toEqual(pars.map((_, i) => (i === 14 ? 3 : 2)));
    });
});

describe('Pacific Harbour in the shipped On Course list', () => {
    beforeEach(() => {
        const page = new DOMParser().parseFromString(readFileSync('index.html', 'utf8'), 'text/html');
        document.body.replaceChildren(document.importNode(page.getElementById('oc-course-select'), true));
    });

    const offered = () => Array.from(document.querySelectorAll('#oc-course-select option'))
        .filter(option => option.value === NAME && !option.hidden).length;

    it('is offered once for 18 holes and never for 9', () => {
        AppState.currentRoundHoles = 18;
        applyRoundTypeToCourseList();
        expect(offered()).toBe(1);
        AppState.currentRoundHoles = 9;
        applyRoundTypeToCourseList();
        expect(offered()).toBe(0);
    });
});
