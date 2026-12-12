import { test, expect } from '@playwright/test';
import { play, setup } from './driver.js';
import { rounds } from './rounds.js';

test('Home starts without a guest deleted in Settings in the same session', async ({ page }) => {
    const [me, sam, jo, lee] = await setup(page, rounds[1]);
    await play(page, { action: 'start' });
    page.once('dialog', dialog => dialog.accept());
    await page.locator('#btn-oc-more').click();
    await page.locator('#btn-oc-exit').click();
    await expect(page.locator('#oc-quick-start-players')).toContainText('Sam');
    await page.locator('#tab-btn-settings').click();
    page.once('dialog', dialog => dialog.accept());
    await page.locator(`.guest-delete-btn[data-uid="${sam}"]`).click();
    await expect(page.locator('#settings-guests-status')).toHaveText('Sam deleted.');

    await page.locator('.tab-btn[data-target="tab-whs"]').click();
    const players = await page.locator('#home-players').textContent();
    await page.locator('#btn-home-play').click();
    await expect(page.locator('#oncourse-hub')).toBeVisible();
    const group = await page.evaluate(() => JSON.parse(localStorage.golf_round_state).liveRoundGroups);
    expect(group.map(p => p.uid)).toEqual([me, jo, lee]);
    expect(players).toBe('You, Jo (guest), Lee (guest)');
});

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
