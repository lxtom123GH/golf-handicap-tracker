// Firestore commits the winning card and its version key together. Compare
// against that card, never client clocks (an offline save can arrive last).
export function scoreChangeNote({ holeScores, scoreVersions, lastScoreWrite }, ownWrite) {
    if (!Array.isArray(holeScores) || !lastScoreWrite || !scoreVersions?.[lastScoreWrite]) return '';
    const others = Object.entries(scoreVersions)
        .filter(([id, holes]) => id !== lastScoreWrite && Array.isArray(holes))
        .map(([, holes]) => holes);
    if (!others.length) return '';

    const changes = [];
    for (let h = 1; h <= 18; h++) {
        const current = holeScores.find(hole => hole?.h === h);
        const earlier = others.map(holes => holes.find(hole => hole?.h === h));
        const describe = (label, now, values) => {
            const old = [...new Set(values.filter(value => value !== now))];
            if (old.length) changes.push(`Hole ${h}${label} now ${now}, previously ${old.join(' or ')}.`);
        };
        const gross = hole => Number.isFinite(hole?.gross) ? hole.gross : 'unplayed';
        const putts = hole => Number.isFinite(hole?.putts) ? hole.putts : 0;
        describe('', gross(current), earlier.map(gross));
        describe(' putts', putts(current), earlier.map(putts));
    }
    if (!changes.length) return '';
    const who = !ownWrite ? 'The last save' : ownWrite === lastScoreWrite ? 'This save' : 'Another save';
    return `${who} is on record. ${changes.join(' ')}`;
}
