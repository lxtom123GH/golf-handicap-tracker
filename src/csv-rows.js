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
    const match = /^(\d{4})([-/])(\d{1,2})\2(\d{1,2})(?:(?:T| +)(\d{1,2})(:\d{2}(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?))?$/i.exec(row.date.trim());
    if (!match) throw new RangeError('Invalid CSV round date');
    const [, year, , month, day, hour, timeRest, offset] = match;
    const isoDay = year + '-' + month.padStart(2, '0') + '-' + day.padStart(2, '0');
    // Only an offset-free time needs the day to exist in the importer's zone.
    const calendarDay = new Date(isoDay + 'T09:00:00Z');
    if (calendarDay.getUTCDate() !== Number(day) || (hour && !offset && !parseLocalDate(isoDay))) {
        throw new RangeError('Invalid CSV round date');
    }
    const date = hour ? new Date(isoDay + 'T' + hour.padStart(2, '0') + timeRest) : calendarDay;
    if (Number.isNaN(date.getTime())) throw new RangeError('Invalid CSV round date');

    // 09:00 UTC covers UTC−09 through UTC+14. Use noon UTC if it's still
    // yesterday for the importer. Both instants fall on the CSV day in Australia.
    if (!hour && date.getDate() !== Number(day)) date.setUTCHours(12);

    return {
        uid, course: row.course, rating, slope, adjustedGross, holes,
        notCounting: row.isCounting === 'false', date, importedAt,
    };
}
