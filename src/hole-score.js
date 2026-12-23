// A cleared hole or DNF has no gross score. Keep numeric text from older
// cards, but never let a marker take part in net or Stableford arithmetic.
export function isHoleScore(value) {
    if (typeof value !== 'number' && typeof value !== 'string') return false;
    const strokes = Number(value);
    return Number.isSafeInteger(strokes) && strokes > 0;
}
