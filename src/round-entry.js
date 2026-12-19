import { parseLocalDate } from './dates.js';

export function parseRoundDay(value) {
    if (typeof value !== 'string' || value !== value.trim()) return null;
    const day = parseLocalDate(value);
    return day && day.getFullYear() > 0 ? day : null;
}

// Keep the form's rating-relative floor for short courses. Even an all-ace
// round needs one stroke per hole.
export function minimumAdjustedGross(holes, rating) {
    const floor = holes === 9 ? 25 : 50;
    return Number.isFinite(rating)
        ? Math.max(holes, Math.min(floor, Math.floor(rating - 20)))
        : floor;
}

export function isRoundPlayerId(uid) {
    return typeof uid === 'string' && uid.length > 0 && uid === uid.trim() && !uid.includes('/');
}

// The card supports par 3 and up, with totals up to 40 per nine.
export function isRoundPar(par, holes) {
    return Number.isInteger(par) && par >= 3 * holes && par <= (holes / 9) * 40;
}

// Match the per-player Daily HC input. Calculated Daily Handicaps can
// exceed this range on a difficult tee.
export function isHandicapOverride(value) {
    return Number.isFinite(value) && value >= -10 && value <= 54 && Number.isInteger(value * 10);
}
