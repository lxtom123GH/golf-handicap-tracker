import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { registerAndVerifySignup, seedPreapprovedEmail, throwawayEmail } from './helpers/emulator.js';

// Check the confirmed result against the same rules as the app.
const rulesLoaded = Boolean(JSON.parse(readFileSync(process.env.EMU_CONFIG || 'firebase.json', 'utf8')).firestore?.rules);

test('landscape Locker Room header stays neutral while offline and after saving with an unfinished guest', async ({ page }) => {
    test.setTimeout(120_000);
    const email = throwawayEmail('locker');
    await seedPreapprovedEmail(email);
    await page.goto('/');
    await page.locator('#btn-register').click();
    await page.locator('#auth-name').fill('West Golfer');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill('e2e-password-1');
    await registerAndVerifySignup(page, email);

    await page.locator('.tab-btn[data-target="tab-oncourse"]').click();
    await page.locator('#btn-round-9').click();
    await page.locator('#oc-course-select').selectOption('Keperra – West Course (9 holes)');
    await page.locator('#oc-tee-select').selectOption('Blue (Men)');
    await page.locator('#oc-guest-name').fill('Sam');
    await page.locator('#btn-oc-add-guest').click();
    await expect(page.locator('#oc-players-list')).toContainText('Sam');
    await page.locator('#btn-oc-start').click();

    // Leave the guest without a handicap or scores so that card stays a draft.
    const mine = page.locator('#oc-group-scores .compact-score-card').first();
    for (let hole = 1; hole <= 9; hole++) {
        for (let stroke = 0; stroke < 4; stroke++) await mine.locator('.btn-grid-plus').click();
        await expect(mine.locator('.oc-score-value')).toHaveText('4');
        if (hole < 9) await page.locator('#btn-oc-next-hole').click();
    }
    await page.context().setOffline(true);
    await page.locator('#btn-oc-more').click();
    await page.locator('#btn-oc-finish').click();
    await page.locator('#btn-oc-save-whs').click();
    await page.setViewportSize({ width: 812, height: 375 });

    const subtitle = page.locator('#oc-locker-room .branding p');
    const heading = page.locator('#locker-room-msg');
    const detail = page.locator('#locker-room-note');
    const draft = 'Draft on this phone only, excluded from scoring and competition: Sam.';
    await expect(heading).toHaveText('Save not confirmed');
    await expect(detail).toHaveText('Card kept on this phone. Reconnect or check again. ' + draft);
    await expect(subtitle).toBeVisible();
    const pending = await subtitle.innerText();
    expect(pending).toBe('Round finished');
    if (!rulesLoaded) return;

    await page.context().setOffline(false);
    await expect(heading).toHaveText('Round Saved Successfully', { timeout: 30_000 });
    await expect(detail).toHaveText('Included: West Golfer. ' + draft
        + ' No Daily Handicap is available, so this round is gross-only.'
        + ' Check your index and handicap category, or enter a known Daily Handicap at Start Round.');
    await expect(subtitle).toBeVisible();
    expect({ pending, confirmed: await subtitle.innerText() }).toEqual({
        pending: 'Round finished', confirmed: 'Round finished',
    });
});
