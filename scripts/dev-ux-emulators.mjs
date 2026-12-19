// One command, existing private-port demo harness, five isolated synthetic users.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { fail, showHelp } from './cli.mjs';

export function uxHarnessCommand(args = []) {
    const allowed = new Set(['--check', '--iphone-se']);
    const unknown = args.find(arg => !allowed.has(arg));
    if (unknown !== undefined) throw new Error(`Unexpected argument "${unknown}". Use only --check and/or --iphone-se`);
    const check = args.includes('--check');
    return {
        args: ['scripts/run-e2e-isolated.mjs', 'tests/e2e/local-ux-harness.spec.js',
            `--project=${args.includes('--iphone-se') ? 'iphone-se' : 'phone'}`,
            ...(check ? [] : ['--headed'])],
        hold: check ? '0' : '1',
    };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const usage = `Usage: node scripts/dev-ux-emulators.mjs [--check] [--iphone-se]
Open five synthetic users. --check runs headlessly and exits. --iphone-se selects the smaller phone.`;
    showHelp(usage);
    let command;
    try { command = uxHarnessCommand(process.argv.slice(2)); }
    catch (error) { fail(`${error.message}\n${usage}`, 2); }
    console.log(command.hold === '1'
        ? 'Opening five synthetic emulator users. Keep this terminal open; Ctrl+C stops the session.'
        : 'Checking five synthetic emulator users and saving phone screenshots.');
    const result = spawnSync(process.execPath, command.args, {
        cwd: fileURLToPath(new URL('..', import.meta.url)), stdio: 'inherit',
        env: { ...process.env, UX_HARNESS_HOLD: command.hold },
    });
    if (result.error) fail(`Could not start the UX harness: ${result.error.message}`);
    process.exit(result.status ?? 1);
}
