import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { registerAndVerifySignup, seedPreapprovedEmail, throwawayEmail } from './helpers/emulator.js';

// firebase.ci.json starts the emulator without firestore.rules, so there the
// guest's out-of-range card is accepted and only the pending half can be checked.
// scripts/run-e2e-isolated.mjs loads the rules and checks the refusal too.
const rulesLoaded = Boolean(JSON.parse(readFileSync(process.env.EMU_CONFIG || 'firebase.json', 'utf8')).firestore?.rules);

test('landscape Locker Room header stays neutral while offline and after a guest save is refused', async ({ page }) => {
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

    // A full card at gross 201 with no handicap reaches the real denial path.
    const mine = page.locator('#oc-group-scores .compact-score-card').first();
    for (let hole = 1; hole <= 9; hole++) {
        for (let stroke = 0; stroke < 4; stroke++) await mine.locator('.btn-grid-plus').click();
        await expect(mine.locator('.oc-score-value')).toHaveText('4');
        await page.evaluate(n => {
            for (let i = 0; i < n; i++) document.querySelectorAll('#oc-group-scores .btn-grid-plus')[1].click();
        }, hole === 9 ? 25 : 22);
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
    await expect(heading).toHaveText('Save not confirmed');
    await expect(detail).toContainText('Card kept on this phone');
    await expect(subtitle).toBeVisible();
    const pending = await subtitle.innerText();
    expect(pending).toBe('Round finished');
    if (!rulesLoaded) return;

    await page.context().setOffline(false);
    await expect(page.locator('#oc-save-feedback')).toContainText('Save refused', { timeout: 30_000 });
    await expect(page.locator('#oc-finish-modal')).toBeVisible();
    await expect(subtitle).toBeHidden();
    expect(await subtitle.textContent()).toContain(pending);
    const snapshot = await page.evaluate(() => JSON.parse(localStorage.golf_round_state));
    expect(snapshot.liveRoundGroups[1].name).toBe('Sam');
    expect(Object.values(snapshot.liveRoundGroups[1].scores).reduce((a, b) => a + b)).toBe(201);
});
