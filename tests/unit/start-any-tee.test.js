// Starting a round on any tee (owner 2026-12-13): a 9-hole round sent off
// the 5th, and a Keperra North round sent off the 14th tee sign.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppState } from '../../src/state.js';
import { COURSE_DATA, KEPERRA_GPS } from '../../src/course-data.js';
import { holeOrder, nextHole, physicalHoleNumber, startHoleOptions } from '../../src/round-hole-order.js';
import { computeBingoBangoBongo } from '../../src/side-games.js';
import { bindHoleNav, courseGreenFor, loadHole } from '../../src/oncourse.js';
import { renderStartHoleOptions } from '../../src/modules/event-binders.js';
import { renderHoleJumper } from '../../src/modules/card-render.js';
import { forgetRoundInMemory, loadRoundState, saveRoundState } from '../../src/persistence.js';

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: { currentUser: { uid: 'me' } }, functions: {} }));
vi.mock('../../src/ui.js', () => ({ UI: {} }));
vi.mock('firebase/firestore', async importOriginal => ({
    ...await importOriginal(),
    doc: (_db, collection, id) => collection + '/' + id,
    setDoc: vi.fn(() => new Promise(() => {})),
}));

const NORTH = 'Keperra – North Course (9 holes)';
const OLD = 'Keperra – Old Course (9 holes)';
const northHoles = COURSE_DATA[NORTH]['White (Men)'].physicalHoles;

describe('start on any tee', () => {
    beforeEach(() => {
        localStorage.clear();
        AppState.activeRoundId = null;
        document.body.innerHTML = `
            <select id="oc-course-select"><option value="${NORTH}">N</option><option value="${OLD}">O</option></select>
            <select id="oc-tee-select"><option value="White (Men)">W</option></select>
            <select id="oc-start-hole"></select>
            <span id="oc-hole-display"></span><span id="oc-par-display"></span>
            <button id="btn-oc-prev-hole"></button><button id="btn-oc-next-hole"></button>
            <div id="oc-group-scores"></div>`;
        AppState.currentUser = { uid: 'me' };
        AppState.currentRoundHoles = 9;
    });

    it('labels the start-hole options with the tee-sign number, values stay the round hole', () => {
        document.getElementById('oc-course-select').value = NORTH;
        renderStartHoleOptions();
        const opts = [...document.querySelectorAll('#oc-start-hole option')];
        expect(opts.map(o => o.value)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9']);
        expect(opts.map(o => o.textContent)).toEqual(
            [10, 11, 12, 13, 14, 15, 16, 17, 18].map(n => `Hole ${n}`));
        document.getElementById('oc-start-hole').value = '5'; // the "Hole 14" option
        document.getElementById('oc-course-select').value = OLD;
        renderStartHoleOptions();
        expect(document.getElementById('oc-start-hole').value).toBe('5');
        expect(document.querySelector('#oc-start-hole option[value="5"]').textContent).toBe('Hole 5');
    });

    it('keeps round-hole labels when physical numbers repeat or are missing', () => {
        const twice = [1, 2, 3, 4, 5, 6, 7, 8, 9, 1, 2, 3, 4, 5, 6, 7, 8, 9];
        expect(startHoleOptions(18, twice).map(o => o.label)[9]).toBe('Hole 10');
        expect(startHoleOptions(9, []).map(o => o.label)[4]).toBe('Hole 5');
        expect(startHoleOptions(9, undefined).map(o => o.value)).toHaveLength(9);
    });

    it('plays 5..9 then 1..4 and maps North round hole 5 to physical 14 for GPS', () => {
        expect(holeOrder(9, 5)).toEqual([5, 6, 7, 8, 9, 1, 2, 3, 4]);
        expect(nextHole(9, 9, 5)).toBe(1);
        expect(nextHole(4, 9, 5)).toBeNull();
        expect(holeOrder(9, 5).map(h => physicalHoleNumber(northHoles, h)))
            .toEqual([14, 15, 16, 17, 18, 10, 11, 12, 13]);
        const green = courseGreenFor('keperra', physicalHoleNumber(northHoles, 5), null);
        const k = KEPERRA_GPS[14];
        expect(green.c).toEqual([k[0], k[1]]);
    });

    it('shows the physical hole on the round strip (and Fast card), survives a reload', () => {
        AppState.currentRoundCourseName = NORTH;
        AppState.currentRoundTee = 'White (Men)';
        AppState.currentCoursePars = [4, 5, 3, 5, 4, 4, 4, 3, 4];
        AppState.currentRoundStartHole = 5;
        AppState.currentHole = 5;
        AppState.liveRoundGroups = [
            { uid: 'me', name: 'A', scores: {}, simpleStats: {}, compStats: {}, dailyHandicap: null },
            { uid: 'guest_1', name: 'B', scores: {}, simpleStats: {}, compStats: {}, dailyHandicap: null },
        ];
        AppState.activeRoundId = 'round_start_any_tee';
        bindHoleNav();
        loadHole();
        expect(document.getElementById('oc-hole-display').textContent).toBe('Hole 14');
        expect(document.getElementById('oc-par-display').textContent).toBe('Par 4');
        AppState.currentHole = 9;
        loadHole();
        expect(document.getElementById('oc-hole-display').textContent).toBe('Hole 18');
        saveRoundState();
        forgetRoundInMemory();
        expect(AppState.currentRoundStartHole).toBe(1);
        expect(loadRoundState()).toBe(true);
        expect(AppState.currentRoundStartHole).toBe(5);
        expect(holeOrder(AppState.currentRoundHoles, AppState.currentRoundStartHole)[0]).toBe(5);
    });

    it('keys BBB awards by round hole and walks them in play order', () => {
        const players = [{ uid: 'a' }, { uid: 'b' }];
        const awards = { 5: { bingo: 'a' }, 9: { bango: 'b' }, 1: { bongo: 'b' }, 4: { bingo: 'b' } };
        const { perPlayer, log } = computeBingoBangoBongo(players, 9, awards, holeOrder(9, 5));
        expect(log.map(e => e.hole)).toEqual([5, 6, 7, 8, 9, 1, 2, 3, 4]);
        expect(perPlayer).toEqual({ a: 1, b: 3 });
    });

    it('labels the hole jumper with the tee-sign number, jumping still uses the round hole', () => {
        document.body.insertAdjacentHTML('beforeend', '<div id="hole-jumper-container"></div>');
        Element.prototype.scrollIntoView = () => {};
        AppState.currentRoundCourseName = NORTH;
        AppState.currentRoundTee = 'White (Men)';
        AppState.currentRoundStartHole = 1;
        AppState.currentHole = 3;
        renderHoleJumper();
        const btns = [...document.querySelectorAll('#hole-jumper-container button')];
        expect(btns.map(b => b.textContent)).toEqual(['✓', '✓', '12', '13', '14', '15', '16', '17', '18']);
        expect(btns.map(b => b.getAttribute('aria-label'))).toEqual(
            ['Hole 10 played', 'Hole 11 played', ...[12, 13, 14, 15, 16, 17, 18].map(n => `Go to hole ${n}`)]);
        btns[3].click(); // "13" on the tee sign is round hole 4
        expect(AppState.currentHole).toBe(4);
        AppState.currentRoundCourseName = 'Not a course';
        renderHoleJumper();
        expect(document.querySelector('#hole-jumper-container button:last-child').textContent).toBe('9');
    });
});
