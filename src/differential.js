// @ts-check
// A played round's own gross differential. A nine remains a nine; completed
// pairs are constructed by ga-score-record.js. GA Jan2026 §§3B,5F(vii).
import { grossDifferentialDecimal, roundHandicap } from './handicap-decimal.js';
import { isValidRound } from './round-validity.js';

/**
 * Retained export for old imports only. No invented unplayed nine under GA.
 * @type {(handicapIndex?: number|string|null) => null}
 */
export function expectedNineDifferential() { return null; }

/**
 * The optional legacy index has no bearing on the played round.
 * @type {(round: import('./round-validity.js').RoundInput, handicapIndex?: number|string|null) => number|null}
 */
export function roundDifferential(round) {
    if (!isValidRound(round)) return null;
    return roundHandicap(grossDifferentialDecimal(round));
}
