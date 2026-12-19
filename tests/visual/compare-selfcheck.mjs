// The standalone self-check and unit suite share the same behavioural probes.
import { dirname, join } from 'node:path';
import { fail, parseCli, resolveDependency } from '../../scripts/cli.mjs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
parseCli('Usage: node tests/visual/compare-selfcheck.mjs\nRun the visual comparison fixture tests with Vitest.');
const root = fileURLToPath(new URL('../../', import.meta.url));
const cli = join(dirname(resolveDependency('vitest/package.json')), 'vitest.mjs');
const result = spawnSync(process.execPath, [cli, 'run', 'tests/unit/visual-comparison.test.js'], {
    cwd: root, stdio: 'inherit',
});
if (result.error) fail(`Could not start Vitest: ${result.error.message}`);
process.exitCode = result.status ?? 1;
