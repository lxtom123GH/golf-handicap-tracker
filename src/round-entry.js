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
