const graphemes = typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null;

/** Keep combining marks and joined characters together in an avatar. */
export function playerInitial(name) {
    const text = (name || '?').normalize();
    const first = graphemes
        ? graphemes.segment(text).containing(0).segment
        : String.fromCodePoint(text.codePointAt(0));
    return first.toLocaleUpperCase();
}
