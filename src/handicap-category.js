// @ts-check
// Setup-only choices. Weak keys prevent carrying a category into another round,
// account or serialized score/backup. Never infer it from names or tee colours.
/** @typedef {'men'|'women'} HandicapCategory */
/** @type {WeakMap<object, HandicapCategory>} */
const choices = new WeakMap();

/**
 * @param {object} player
 * @returns {HandicapCategory|null}
 */
export function playerHandicapCategory(player) { return choices.get(player) || null; }

/**
 * @param {object|null|undefined} player
 * @param {string|null|undefined} value - Any unrecognised choice clears the category.
 * @returns {void}
 */
export function setPlayerHandicapCategory(player, value) {
    if (!player || typeof player !== 'object') return;
    if (value === 'men' || value === 'women') choices.set(player, value);
    else choices.delete(player);
}

/**
 * Reject a labelled rating that contradicts an explicit choice.
 * An unlabelled or custom rating remains the user's supplied input.
 * @param {string|null|undefined} category
 * @param {string} [teeName]
 * @returns {HandicapCategory|null}
 */
export function categoryForRating(category, teeName = '') {
    if (category !== 'men' && category !== 'women') return null;
    const label = String(teeName).toLowerCase();
    if (/\bwomen\b/.test(label)) return category === 'women' ? category : null;
    if (/\bmen\b/.test(label)) return category === 'men' ? category : null;
    return category;
}
