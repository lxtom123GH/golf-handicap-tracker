import { parseLocalDate } from './dates.js';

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
    // The template supplies a calendar day. Keep explicit ISO timestamps
    // intact and let the importer's per-row error handling report bad dates.
    const match = /^(\d{4}-\d{2}-\d{2})(T.+)?$/i.exec(row.date.trim());
    const day = parseLocalDate(match?.[1]);
    const date = match?.[2] ? new Date(match[0]) : day;
    if (!day || Number.isNaN(date.getTime())) throw new RangeError('Invalid CSV round date');
    // Local noon keeps a date-only round on the same day across Australian time zones.
    if (!match[2]) date.setHours(12, 0, 0, 0);

    return {
        uid, course: row.course, rating, slope, adjustedGross, holes,
        notCounting: row.isCounting === 'false', date, importedAt,
    };
}
