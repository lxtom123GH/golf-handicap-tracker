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
    // Normalize only year-first dates with a consistent separator. Check the
    // calendar day separately because Date can roll an invalid day into March.
    // Allow spreadsheet spacing before the hour, but only attached ISO offsets.
    const match = /^(\d{4})([-/])(\d{1,2})\2(\d{1,2})(?:(?:T| +)(\d{1,2})(:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?))?$/i.exec(row.date.trim());
    if (!match) throw new RangeError('Invalid CSV round date');
    const [, year, , month, day, hour, timeRest] = match;
    const isoDay = year + '-' + month.padStart(2, '0') + '-' + day.padStart(2, '0');
    const localDay = parseLocalDate(isoDay);
    const date = hour ? new Date(isoDay + 'T' + hour.padStart(2, '0') + timeRest) : localDay;
    if (!localDay || Number.isNaN(date.getTime())) throw new RangeError('Invalid CSV round date');

    // Local noon keeps a date-only round on the same day across Australian time zones.
    if (!hour) date.setHours(12, 0, 0, 0);

    return {
        uid, course: row.course, rating, slope, adjustedGross, holes,
        notCounting: row.isCounting === 'false', date, importedAt,
    };
}
