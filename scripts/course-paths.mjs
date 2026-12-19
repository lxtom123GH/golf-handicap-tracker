/** Validate filename components before requesting data or writing public assets. */
export function isCourseSlug(slug) {
    return typeof slug === 'string' && /^[a-z0-9_-]+$/i.test(slug);
}

export function isHoleNumber(value) {
    return typeof value === 'string' && /^\d+$/.test(value);
}
