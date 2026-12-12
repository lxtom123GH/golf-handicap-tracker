import { test, expect } from '@playwright/test';
import { setup, play } from './driver.js';
import { rounds } from './rounds.js';
import { interrupt } from './interrupt.js';

// Reproduce a fetch landing while Chromium stops the outgoing worker.
// Repeat with --repeat-each and count actual restarts separately from attempts.
for (const round of rounds) test(`${round.name} busy worker at Start`, async ({ page, context }) => {
    const log = [];
    const session = await context.newCDPSession(page);
    session.on('ServiceWorker.workerVersionUpdated', ({ versions }) => {
        for (const { scriptURL, status, runningStatus } of versions) {
            log.push([Date.now(), new URL(scriptURL).search, status, runningStatus]);
        }
    });
    await session.send('ServiceWorker.enable');
    const uids = await setup(page, round);
    await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated');
    await play(page, { action: 'start' });
    const before = await page.evaluate(() => JSON.parse(localStorage.golf_round_state));
    expect(before.liveRoundGroups.map(p => p.uid)).toEqual(uids);
    await page.evaluate(() => {
        const traffic = setInterval(() => fetch('/manifest.json').catch(() => {}), 2);
        setTimeout(() => clearInterval(traffic), 1100);
    });
    try {
        await interrupt(page, 'worker', null, { step: 1 });
    } finally {
        const restart = log.some(([, url, status, running]) => !url && status === 'activated' && running === 'starting');
        console.log(`${round.name} incumbent restart=${restart} ${JSON.stringify(log)}`);
    }
    expect(await page.evaluate(() => JSON.parse(localStorage.golf_round_state))).toEqual(before);
    await expect(page.locator('#oc-group-scores .oc-score-value')).toHaveText(uids.map(() => '0'));
});
