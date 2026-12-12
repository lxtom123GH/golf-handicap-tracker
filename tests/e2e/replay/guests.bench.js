import { test, expect } from '@playwright/test';
import { play, setup } from './driver.js';
import { rounds } from './rounds.js';

// Deliver a second click to the same handler in the same turn, while
// createGuest is awaiting Firestore. A physical tap on a disabled button
// normally never gets this far. Keep this separate from ordinary setup.
test('foursome setup tolerates re-entry while adding Jo', async ({ page }) => {
    await page.addInitScript(() => {
        window.addEventListener('click', event => {
            const button = event.target;
            if (!event.isTrusted || button.id !== 'btn-oc-add-guest'
                || document.getElementById('oc-guest-name').value !== 'Jo') return;
            window.reenteredAdd = button.disabled;
            button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        });
    });
    const uids = await setup(page, rounds[1]);
    expect(await page.evaluate(() => window.reenteredAdd)).toBe(true);
    await play(page, { action: 'start' });
    const group = await page.evaluate(() => JSON.parse(localStorage.golf_round_state).liveRoundGroups);
    expect(group.map(p => p.uid)).toEqual(uids);
    expect(group.map(p => p.name)).toEqual(['Replay', 'Sam', 'Jo', 'Lee']);
});
