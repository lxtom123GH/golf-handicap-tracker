import '../helpers/enable-save-repair.js';
import { beforeEach, expect, it, vi } from 'vitest';
import { COURSE_DATA } from '../../src/course-data.js';
import { AppState } from '../../src/state.js';
import { roundDifferential } from '../../src/differential.js';

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: {}, functions: {} }));
vi.mock('../../src/ui.js', () => ({ UI: {} }));
import { UI } from '../../src/ui.js';
import { openFinishModal } from '../../src/oncourse.js';

const course = 'Keperra – West Course (9 holes)';
const pars = [4, 4, 4, 4, 5, 4, 3, 4, 3];
const si = [7, 1, 5, 2, 4, 3, 8, 9, 6];
// DH 10 gives the extra stroke to physical 20 instead of 22.
// Points on 19–27 move from 0 2 2 2 2 2 2 2 2 to 0 3 2 1 2 2 2 2 2 (both 16).
const scores = [11, 5, 5, 6, 6, 5, 4, 5, 4];

beforeEach(() => {
    document.body.innerHTML = '<p id="oc-save-feedback"></p><div id="oc-finish-modal"></div><input id="oc-finish-holes"><span id="points"></span>';
    UI.sumTotalPoints = document.getElementById('points');
    UI.ocTeeSelect = { value: '' }; // reset by a reload
    AppState.currentUser = { uid: 'west-player' };
    AppState.currentRoundCourseName = course;
    AppState.currentRoundTee = 'Blue (Men)';
    AppState.currentRoundHoles = 9;
    AppState.currentCoursePars = [...pars];
    AppState.currentHoleShots = [];
    AppState.liveRoundGroups = [{ uid: 'west-player', dailyHandicap: 10,
        scores: Object.fromEntries(scores.map((s, i) => [i + 1, s])), simpleStats: {} }];
});

it('uses the saved West stroke chart in the finish summary after reload', () => {
    openFinishModal();
    expect(UI.sumTotalPoints.textContent).toBe('16');
});

it('detects moving the extra stroke from the net-birdie hole to the blob', () => {
    const tee = COURSE_DATA[course]['Blue (Men)'];
    const original = tee.strokeIndex;
    try {
        tee.strokeIndex = [1, 7, 5, 2, 4, 3, 8, 9, 6];
        openFinishModal();
        expect(UI.sumTotalPoints.textContent).toBe('15');
    } finally { tee.strokeIndex = original; }
});

it('pins the West pars and nine-hole stroke chart without assuming JSON has scoring metadata', () => {
    const tee = COURSE_DATA[course]['Blue (Men)'];
    expect(tee.pars).toEqual(pars);
    expect(tee.strokeIndex).toEqual(si);
});

it('asserts raw nine-hole components without inventing an unplayed half', () => {
    const round = { adjustedGross: 44, rating: 35, slope: 131, holesPlayed: 9 };
    expect(roundDifferential(round, null)).toBe(7.8);
    expect(roundDifferential({ ...round, adjustedGross: 47 }, 18)).toBe(10.4);
});
