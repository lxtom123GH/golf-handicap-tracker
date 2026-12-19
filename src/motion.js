// Explicit smooth scrolling overrides the reduced-motion CSS rule.
export function scrollBehavior() {
    return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
}
