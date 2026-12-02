// ==========================================================================
// shot-entry.js — S12 Part E: how the golfer logs each shot (pure).
// ==========================================================================
//
// 'both' uses the map and button grids.
// 'draw'            — the map stays; the intent/result button grids collapse
//                     into Details disclosures (still there, closed).
// 'buttons'         — the button grids stay; #section-line and the draw
//                     button hide.
// 'map'             — owner 2026-10-04 ("the map isn't full screen"): every
//                     new shot opens on the full-screen map (draw mode) with
//                     the club row + Log docked under it; Done shows the rest
//                     of the wizard. Grids stay open behind it, as in 'both'.
// Map first is the default.
// Saved device choices are kept.
//
// Pure only: the visibility decision is a function of the preference
// (S12 E unit gate). AppState/storage wiring lives in event-binders.js.

export const SHOT_ENTRY_PREFS = ['draw', 'buttons', 'both', 'map'];
export const DEFAULT_SHOT_ENTRY = 'map';

export function nextStrokeNumber(shots, hole) {
    let next = 1;
    for (const shot of shots || []) {
        if (shot.planned || (shot.hole != null && shot.hole !== hole)) continue;
        const penalties = shot.penalty === 'Local Rule (Fairway Drop)' ? 2 : Number(Boolean(shot.penalty));
        const number = Number.isInteger(shot.shotNumber) ? shot.shotNumber : next;
        next = Math.max(next, number + 1 + penalties);
    }
    return next;
}

export function normaliseShotEntry(pref) {
    return SHOT_ENTRY_PREFS.includes(pref) ? pref : DEFAULT_SHOT_ENTRY;
}

export function shotEntryVisibility(pref) {
    const p = normaliseShotEntry(pref);
    return {
        pref: p,
        lineSection: p !== 'buttons',
        drawButton: p !== 'buttons',
        resultGridsOpen: p !== 'draw',
        mapFirst: p === 'map',
    };
}
