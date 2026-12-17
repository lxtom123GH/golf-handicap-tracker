// ==========================================
// competition-starting-points.js — the "Base − Handicap" starting points a
// competition round is credited with
// ==========================================
//
// Pure: no DOM, no Firebase. competitions.js reads the form and calls this.
//
// Cross-review 17 Dec (#184): the first version subtracted the WHOLE handicap
// on every hole — base 2/hole, index 18, 18 holes came out at
// (2 − 18) × 18 = −288. Handicap strokes are not taken on every hole; they are
// allocated across the holes by stroke index (WHS Rules of Handicapping,
// Appendix E; GA stroke-index guidance), which is what strokesReceived()
// already does for Stableford and the side games. So the per-hole rule is
// "base − the strokes this player receives on that hole", summed over the
// holes played. Over a full set of stroke indexes those strokes total exactly
// the handicap (the stroke-allocation.js invariant).

import { HandicapDecimal, roundHandicap } from './handicap-decimal.js';
import { strokesReceived } from './stroke-allocation.js';

/**
 * The whole-number handicap a competition round subtracts.
 *
 * The log form records no tee, slope or rating, so a true Daily Handicap
 * cannot be computed here. What can be applied is the rest of the rule:
 * the Handicap Index is halved for nine holes (WHS/GA; the same scaling as
 * calculateDailyHandicap in whs.js) and rounded to a whole number, ties
 * toward +∞ like every other handicap in the app (handicap-decimal.js).
 *
 * @param {string|number|null} handicapIndex - e.g. "18.4", or "-1.2" for +1.2.
 * @param {number} [holes=18] - 9 or 18.
 * @returns {number|null} Whole-number handicap, or null when the index is unknown.
 */
export function competitionHandicap(handicapIndex, holes = 18) {
    if (handicapIndex === null || handicapIndex === undefined || handicapIndex === '') return null;
    const index = Number(handicapIndex);
    if (!Number.isFinite(index)) return null;
    return roundHandicap(new HandicapDecimal(index).times(holes === 9 ? 9 : 18).div(18), 0);
}

const calculated = (rule) => rule?.type === 'handicap_calculated';

/**
 * Starting points for one competition round.
 *
 * - Round rule, fixed: + value. Handicap: value − handicap, once.
 * - Hole rule, fixed: + value per hole played. Handicap: for each hole,
 *   value − strokes received on that hole by stroke index. The form does not
 *   say which holes or the course's stroke indexes, but every hole played
 *   carries exactly one stroke index 1..holes on the chart for that many
 *   holes, so summing over 1..holes is exact for any course.
 *
 * @param {object} sp - competition.startingPoints: { round?, hole? }, each
 *   { enabled, type: 'fixed'|'handicap_calculated', value }.
 * @param {string|number|null} handicapIndex - The player's Handicap Index.
 * @param {number} [holes=18] - 9 or 18.
 * @returns {{points: number, handicap: number|null}|{points: null, handicap: null}}
 *   points is null when a handicap rule applies and the index is unknown.
 */
export function competitionStartingPoints(sp, handicapIndex, holes = 18) {
    const n = holes === 9 ? 9 : 18;
    const round = sp?.round?.enabled ? sp.round : null;
    const hole = sp?.hole?.enabled ? sp.hole : null;
    const needsHandicap = calculated(round) || calculated(hole);
    const handicap = needsHandicap ? competitionHandicap(handicapIndex, n) : null;
    if (needsHandicap && handicap === null) return { points: null, handicap: null };

    let points = 0;
    if (round) points += (Number(round.value) || 0) - (calculated(round) ? handicap : 0);
    if (hole) {
        // Σ(base − strokes on hole) = base × holes − Σ strokes. Summing the
        // whole strokes first keeps a fractional base (0.1/hole) exact.
        let strokes = 0;
        if (calculated(hole)) {
            for (let si = 1; si <= n; si++) strokes += strokesReceived(handicap, si, n);
        }
        points += (Number(hole.value) || 0) * n - strokes;
    }
    return { points, handicap };
}
