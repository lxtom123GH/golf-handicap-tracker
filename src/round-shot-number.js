import { AppState } from './state.js';

/** A penalty advances the score without creating another shot document. */
export function nextShotNumber() {
    const hole = AppState.currentHole;
    const player = AppState.liveRoundGroups.find(p => p.uid === AppState.currentUser?.uid);
    const shots = (AppState.currentHoleShots || []).filter(s => !s.planned && (s.hole == null || s.hole === hole));
    let lastStroke = Math.max(Number(player?.scores?.[hole]) || 0, shots.length);
    for (const shot of shots) {
        lastStroke = Math.max(lastStroke, Number(shot.shotNumber) || 0);
    }
    return lastStroke + 1;
}
