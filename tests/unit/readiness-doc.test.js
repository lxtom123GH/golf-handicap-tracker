// @vitest-environment node
import { expect, it } from 'vitest';
import { existsSync, readFileSync, statSync } from 'node:fs';

it('keeps the dated personal readiness/deployment report out of the repo root', () => {
    expect(existsSync('SUNDAY-READINESS.md')).toBe(false);
});

it('links the README to the incident runbook', () => {
    const runbook = 'docs/RUNBOOK.md';
    expect(readFileSync('README.md', 'utf8')).toContain(`](${runbook})`);
    expect(statSync(runbook).isFile()).toBe(true);
});
