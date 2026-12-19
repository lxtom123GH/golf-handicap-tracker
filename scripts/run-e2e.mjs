import { spawnSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { portOverride, readEmulatorConfig, resolveDependency, showHelp } from './cli.mjs';

showHelp(`Usage: node scripts/run-e2e.mjs [Playwright test arguments...]
Run the E2E matrix with local emulators. EMU_CONFIG selects the emulator config (default firebase.json).
Use --project=<name> or --grep <pattern> to filter. See npx playwright test --help for all options.`);
const playwrightCli = resolveDependency('@playwright/test/cli');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
readEmulatorConfig(resolve(root, process.env.EMU_CONFIG || 'firebase.json'));
for (const name of ['EMU_AUTH_PORT', 'VITE_PREVIEW_PORT']) portOverride(name);

console.log('\nRunning the full E2E matrix in one emulator process.\n');
const result = spawnSync(process.execPath, [playwrightCli, 'test'].concat(process.argv.slice(2)), {
    env: process.env,
    stdio: 'inherit',
});

if (result.error) {
    console.error(`Could not start Playwright: ${result.error.message}`);
    process.exit(1);
}
if (result.signal) {
    console.error(`The E2E suite stopped by ${result.signal}.`);
    process.exit(1);
}
if (result.status !== 0) {
    console.error(`The E2E suite failed with exit code ${result.status}.`);
    process.exit(result.status || 1);
}
