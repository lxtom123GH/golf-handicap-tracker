import { basename } from 'node:path';
import { pathToFileURL } from 'node:url';

// Imported helpers must ignore flags intended for their caller.
export function cliUsage(url, syntax, description) {
    const usage = `Usage: node scripts/${basename(url)} ${syntax}\n${description}`;
    if (url === pathToFileURL(process.argv[1] || '').href &&
        process.argv.slice(2).some(arg => arg === '--help' || arg === '-h')) {
        console.log(usage);
        process.exit(0);
    }
    return usage;
}
