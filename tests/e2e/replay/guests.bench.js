import { test, expect } from '@playwright/test';
import { play, setup } from './driver.js';
import { rounds } from './rounds.js';
import { findDocs, readDoc } from '../helpers/emulator.js';

test('Settings opened before Start cannot delete a guest needed for Save', async ({ page, context }) => {
    const [host, guest] = await setup(page, { mode: 'simple', start: 1, guests: ['Kai'] });
    expect((await readDoc(`users/${host}`)).isAdmin).not.toBe(true);
    const settings = await context.newPage();
    await settings.goto('/');
    await settings.locator('#tab-btn-settings').click();
    const remove = settings.locator(`.guest-delete-btn[data-uid="${guest}"]`);
    await expect(remove).toBeVisible();
    await play(page, { action: 'start' });
    settings.on('dialog', dialog => dialog.accept());
    await remove.click();
    await expect(settings.locator('#settings-guests-status')).toContainText(/round/i);
    expect(await readDoc(`guests/${guest}`)).toMatchObject({ ownerUid: host });
    for (let h = 1; h <= 9; h++) {
        if (h > 1) await play(page, { action: 'next' });
        for (const player of [0, 1]) await play(page, { action: 'par', player });
    }
    await play(page, { action: 'save' });
    await expect.poll(() => findDocs('whs_rounds', 'uid', guest)).toMatchObject([
        { guestOwnerUid: host, totalGross: 35, holesPlayed: 9 },
    ]);
});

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
