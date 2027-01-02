// Compare two npm audit --omit=dev --json reports from the same registry run.
// Public PR logs get counts only. A green comparison is not release approval.
import { readFileSync } from 'node:fs';

const levels = ['info', 'low', 'moderate', 'high', 'critical'];

function findings(file) {
    const report = JSON.parse(readFileSync(file, 'utf8'));
    const rows = Object.entries(report.vulnerabilities);
    if (report.error || report.auditReportVersion !== 2 ||
        report.metadata.vulnerabilities.total !== rows.length) {
        throw new Error('Incomplete audit');
    }
    const entries = new Map();
    for (const [name, { nodes, via, severity }] of rows) {
        if (!nodes.length || !via.length || !levels.includes(severity)) {
            throw new Error('Incomplete finding');
        }
        for (const cause of via) {
            // npm represents indirect causes by package name.
            const indirect = typeof cause === 'string';
            const id = indirect ? cause : cause.source;
            const level = levels.indexOf(indirect ? severity : cause.severity);
            if (!id || level < 0) throw new Error('Unknown advisory');
            for (const path of nodes) {
                entries.set(JSON.stringify([name, path, id]), level);
            }
        }
    }
    return entries;
}

try {
    const base = findings(process.argv[2]);
    const candidate = findings(process.argv[3]);
    const changes = [...candidate].filter(([key, level]) => level > (base.get(key) ?? -1));
    if (changes.length) {
        console.error('New or more severe production audit findings. Review privately.');
        process.exitCode = 1;
    } else if (candidate.size) {
        console.warn('::warning::Existing production findings remain. Hold release for review.');
    } else {
        console.log('No production findings reported.');
    }
} catch {
    console.error('Cannot compare audit reports. Check registry availability and npm format.');
    process.exitCode = 1;
}
