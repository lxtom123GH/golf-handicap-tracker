/**
 * HTML-entity-encode an untrusted string for safe interpolation into innerHTML
 * text or quoted-attribute contexts. (BL-4.17)
 */
export function escapeHtml(value) {
    if (value == null) return '';
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/**
 * Coerce an untrusted stored value to a display number. Real numbers render
 * exactly as before; anything non-numeric (a string that could carry markup,
 * null, undefined) falls back instead of being interpolated raw. (BL-4.17)
 */
export function safeNum(value, fallback = '--') {
    if (value === null || value === undefined || value === '') return fallback;
    const n = Number(value);
    return Number.isFinite(n) ? String(n) : fallback;
}
