// Each match consumes exactly one field and its delimiter. Inside quotes,
// commas and line breaks are data and two double quotes represent one.
export function* csvRows(text) {
    const source = text.trim() + '\n';
    const field = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n|[\r\n])/y;
    const restOfLine = /[^\r\n]*(?:\r\n|[\r\n])/y;
    let row = [];
    while (field.lastIndex < source.length) {
        const start = field.lastIndex;
        const match = field.exec(source);
        if (!match) {
            // Discard this malformed record and resume at the next line.
            restOfLine.lastIndex = start;
            restOfLine.exec(source);
            field.lastIndex = restOfLine.lastIndex;
            yield null;
            row = [];
            continue;
        }
        const [, quoted, plain, delimiter] = match;
        row.push(quoted === undefined ? plain.trim() : quoted.replaceAll('""', '"'));
        if (delimiter !== ',') {
            yield row;
            row = [];
        }
    }
}

export function buildCsvRound(uid, row, { rating, slope, adjustedGross, holes }, importedAt) {
    return {
        uid, course: row.course, rating, slope, adjustedGross, holes,
        notCounting: row.isCounting === 'false', date: new Date(row.date), importedAt,
    };
}
