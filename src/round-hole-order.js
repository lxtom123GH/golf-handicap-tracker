/** Course-hole keys in the order this round is played. Scores and WHS arrays
 * stay keyed by these course holes; only navigation follows this sequence. */
export function holeOrder(totalHoles, startHole = 1) {
    const total = Number.isInteger(Number(totalHoles)) && Number(totalHoles) > 0 ? Number(totalHoles) : 9;
    const requested = Number(startHole);
    const start = Number.isInteger(requested) && requested >= 1 && requested <= total ? requested : 1;
    return Array.from({ length: total }, (_, i) => ((start - 1 + i) % total) + 1);
}

export function holePosition(currentHole, totalHoles, startHole = 1) {
    return holeOrder(totalHoles, startHole).indexOf(Number(currentHole));
}

export function nextHole(currentHole, totalHoles, startHole = 1) {
    const order = holeOrder(totalHoles, startHole);
    const position = order.indexOf(Number(currentHole));
    return position >= 0 && position < order.length - 1 ? order[position + 1] : null;
}

export function previousHole(currentHole, totalHoles, startHole = 1) {
    const order = holeOrder(totalHoles, startHole);
    const position = order.indexOf(Number(currentHole));
    return position > 0 ? order[position - 1] : null;
}

/** The number on the tee sign for a round hole (1-based course-record index).
 * Falls back to the round hole when the tee has no usable physicalHoles. */
export function physicalHoleNumber(physicalHoles, hole) {
    const n = Array.isArray(physicalHoles) ? Number(physicalHoles[Number(hole) - 1]) : NaN;
    return Number.isInteger(n) && n > 0 ? n : Number(hole);
}

/** "Start on hole…" options: value = round hole, label = tee-sign number.
 * If the round's physical numbers repeat (a nine played twice) the labels
 * would be ambiguous, so they stay on the round hole number. */
export function startHoleOptions(totalHoles, physicalHoles) {
    const total = Number(totalHoles) === 18 ? 18 : 9;
    return holeLabelNumbers(total, physicalHoles)
        .map((label, i) => ({ value: String(i + 1), label: `Hole ${label}` }));
}

/** Number to show for round holes 1..total in a hole picker (start-hole
 * options, the hole jumper): the tee-sign numbers, unless they repeat (a
 * nine played twice), when the round hole numbers stay unambiguous. */
export function holeLabelNumbers(totalHoles, physicalHoles) {
    const holes = Array.from({ length: Number(totalHoles) }, (_, i) => i + 1);
    const physical = holes.map(h => physicalHoleNumber(physicalHoles, h));
    return new Set(physical).size === holes.length ? physical : holes;
}
