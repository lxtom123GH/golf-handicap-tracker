import { AppState } from './state.js';
import { COURSE_DATA } from './course-data.js';
import { displayHoleNumbers } from './round-hole-order.js';

// Never use this label as a score, award, navigation or GPS key.
export function liveHoleNumber(hole = AppState.currentHole || 1) {
    const tee = AppState.currentRoundTee || document.getElementById('oc-tee-select')?.value;
    const physical = COURSE_DATA[AppState.currentRoundCourseName]?.[tee]?.physicalHoles;
    return displayHoleNumbers(AppState.currentRoundHoles, physical)[hole - 1] ?? Number(hole);
}
