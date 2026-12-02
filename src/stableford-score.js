/**
 * Converts a total Stableford score back into a WHS-compliant Adjusted Gross Score (AGS).
 * This is used for handicap indexing when hole-by-hole gross scores aren't tracked.
 * Formula: Par + Daily Handicap - (Stableford Points - 2 × holes)
 *
 * The subtracted term is the "played exactly to handicap" Stableford total,
 * which is two points a hole: 36 over eighteen, 18 over nine.
 * PRODUCT SWEEP 2026-09-10 F-1: that figure was the constant 36, so every
 * nine-hole round was written to whs_rounds with an AGS roughly 18 strokes
 * worse than the player actually shot. An 18.0 index shooting 54 on a par-36
 * nine was stored as AGS 80, a Score Differential of 53.5 against a true ~20.
 * Because calculateIndex averages the BEST differentials, a player who mostly
 * plays nines had every differential inflated and their published index pinned
 * to the 54.0 ceiling. An earlier fix caught the other half of this — passing
 * the nine's real par instead of 72 — and left the baseline at 36.
 *
 * @param {number} totalStableford - The total Stableford points for the round.
 * @param {number} dailyHandicap - The Daily Handicap used during the round.
 * @param {number} coursePar - The total par for the holes played (36 for a par-72 nine).
 * @param {number} [holes=18] - Holes played; sets the two-points-a-hole baseline.
 * @returns {number} The theoretical Adjusted Gross Score.
 */
export function convertStablefordToAGS(totalStableford, dailyHandicap, coursePar, holes = 18) {
    // AGS = Par + Daily Handicap - (Stableford Points - 2 × holes)
    return coursePar + dailyHandicap - (totalStableford - 2 * holes);
}
