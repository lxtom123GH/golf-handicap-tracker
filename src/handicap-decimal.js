// @ts-check
import Decimal from 'decimal.js';

// GA January 2026 guide §3B p9 and §3E p10: nearest tenth, ties toward
// positive infinity. A PLUS handicap is negative internally: -5.55 -> -5.5.
// Keep arithmetic decimal until the final rounding, not just the final display.
// Clone avoids changing the rounding policy of any other Decimal consumer.
export const HandicapDecimal = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_CEIL });

/**
 * @param {Decimal.Value} value
 * @param {number} [places=1]
 * @returns {number}
 */
export function roundHandicap(value, places = 1) {
    const result = new HandicapDecimal(value).toDecimalPlaces(places).toNumber();
    return result === 0 ? 0 : result; // scratch, not negative zero
}

/**
 * @param {Decimal.Value} value
 * @returns {string}
 */
export function formatHandicap(value) {
    return roundHandicap(value).toFixed(1);
}

/**
 * @param {import('./round-validity.js').ValidRound} round
 * @returns {Decimal}
 */
export function grossDifferentialDecimal(round) {
    return new HandicapDecimal(Number(round.adjustedGross)).minus(Number(round.rating))
        .times(113).div(Number(round.slope));
}

/**
 * @param {readonly Decimal.Value[]} values
 * @returns {Decimal}
 */
export function meanHandicap(values) {
    return values.reduce((/** @type {Decimal} */ sum, value) => sum.plus(value), new HandicapDecimal(0))
        .div(values.length);
}
