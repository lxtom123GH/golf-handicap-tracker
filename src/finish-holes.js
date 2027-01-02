// finish-holes.js — Simplify C20 (2026-10-07): the finish screen's
// "Confirm Holes Played" default and its mismatch line.
//
// The save converts every scored hole against whatever this dropdown says
// (parForHolesPlayed / convertStablefordToAGS), so 9 holes of points left on
// an 18-hole default gave a far-too-high AGS. The dropdown stays visible and
// editable (it is the WHS checkpoint); only its default changes, and a line
// says so when the holes scored don't match the choice. Pure, unit-tested.

import { holeOrder } from './round-hole-order.js';

/** Hole numbers with a recorded score (> 0), ascending. */
export function scoredHoles(scores) {
    return Object.entries(scores || {})
        .filter(([, s]) => Number(s) > 0)
        .map(([h]) => Number(h))
        .filter(h => Number.isInteger(h) && h > 0)
        .sort((a, b) => a - b);
}

/**
 * 9 when the round is a nine, or an 18 where nobody scored more than nine
 * holes (you walked in at the turn, or played only the back nine);
 * otherwise the round's length.
 * @param {Array<{scores?:Object}>} groups
 * @param {number} roundHoles - the round's planned length (9 or 18)
 */
export function defaultHolesPlayed(groups, roundHoles) {
    if (Number(roundHoles) !== 18) return 9;
    const most = Math.max(0, ...(groups || []).map(p => scoredHoles(p?.scores).length));
    return most > 9 ? 18 : 9;
}

/**
 * Why a round can't count when nine holes are saved off an 18-hole tee, or
 * null. The app has no nine-hole Course Rating for an 18-hole tee, and the
 * 18-hole rating against a nine-hole score gives a differential far too low.
 * @param {number} holesPlayed - the Finish choice (9 or 18)
 * @param {number} teePar - the round's tee par
 * @returns {string|null}
 */
export function nineOnEighteenReason(holesPlayed, teePar) {
    if (Number(holesPlayed) !== 9 || !(Number(teePar) > 40)) return null;
    return 'Nine holes off an 18-hole tee: there is no nine-hole Course Rating for it, so this round is saved but not counted in your index.';
}

/**
 * Why an 18-hole save can't count when a hole has no score, or null.
 * Owner's policy (2 Jan 2027): an incomplete 18 stays in History but out of the
 * unofficial estimate. Golf Australia uses an expected score for holes not
 * played, which the app does not calculate. New saves only: a stored 14 to 17
 * hole round that counts keeps counting.
 * @param {number} holesPlayed - the Finish choice (9 or 18)
 * @param {number} scoredCount - holes this player scored
 * @returns {string|null}
 */
export function tooFewForEighteenReason(holesPlayed, scoredCount) {
    const n = Number(scoredCount) || 0;
    if (Number(holesPlayed) !== 18 || n >= 18) return null;
    return `Only ${n} of 18 holes ${n === 1 ? 'has' : 'have'} a score, so this round is saved in History but not counted in this app's unofficial estimate. The official Golf Australia handicap is what counts.`;
}

/**
 * Holes scored on a stored round kept out by the reason above, or null for any
 * other round. Saved rounds hold the opening words, so keep matching them if the
 * sentence ever changes. Rounds kept out by the old 14-hole rule say "Only 12
 * holes scored" and are null.
 * @param {Object} round - a whs_rounds document
 * @returns {number|null}
 */
export function incompleteEighteenCount(round) {
    const found = /^Only (\d+) of 18 holes ha(?:s|ve) a score\b/.exec(String(round?.notCountingReason ?? ''));
    return found ? Number(found[1]) : null;
}

/**
 * Stableford points for the holes of an 18 that were not played, at net par
 * (2 points a hole); without this each missing hole scored 0 and pushed the
 * adjusted score up 2 strokes. The adjusted score is for show: such a round
 * does not count.
 * @param {number} holesPlayed - the Finish choice (9 or 18)
 * @param {number} scoredCount - holes this player scored
 * @returns {number}
 */
export function unplayedNetParPoints(holesPlayed, scoredCount) {
    if (Number(holesPlayed) !== 18) return 0;
    return 2 * Math.max(0, 18 - (Number(scoredCount) || 0));
}

/**
 * Round holes with no score, in play order, for the holes this card is saved as.
 * Display only: it never says whether a card counts.
 * @param {Object} scores - gross by round hole
 * @param {{roundHoles:number, startHole:number, chosen:number}} options - `chosen` is
 *   the hole count Save uses for this player
 * @returns {number[]|null} null when a nine of an 18 was chosen but the scores don't show which nine
 */
export function unscoredHoles(scores, { roundHoles, startHole, chosen }) {
    const order = holeOrder(roundHoles, startHole);
    const scored = new Set(scoredHoles(scores));
    const gaps = holes => holes.filter(h => !scored.has(h));
    if (order.length !== 18 || Number(chosen) !== 9) return gaps(order);
    const played = order.filter(h => scored.has(h));
    if (played.length >= 9) return [];
    if (!played.length) return null;
    const nine = [order.slice(0, 9), order.slice(9)].find(half => played.every(h => half.includes(h)));
    return nine ? gaps(nine) : null;
}

/** The warning line, or '' when the holes scored match the choice. */
export function holesMismatchText(scoredCount, chosen) {
    const n = Number(scoredCount) || 0;
    const c = Number(chosen) || 0;
    if (n === c) return '';
    return `You scored ${n} hole${n === 1 ? '' : 's'} but chose ${c}.`;
}
