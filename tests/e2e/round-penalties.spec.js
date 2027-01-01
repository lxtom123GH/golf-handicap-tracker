// Finish totals the penalty strokes from every hole, not just the one on screen.
import { test, expect } from '@playwright/test';
import { seedPreapprovedEmail, throwawayEmail, registerAndVerifySignup } from './helpers/emulator.js';

const WEST = 'Keperra – West Course (9 holes)';

async function setUp(page, mode) {
    await page.addInitScript(() => localStorage.setItem('golf.shotEntry', 'map'));
    const email = throwawayEmail('penalties');
    await seedPreapprovedEmail(email);
    await page.goto('/');
    await page.locator('#btn-register').click();
    await page.locator('#auth-name').fill('Display Golfer');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill('e2e-password-1');
    await registerAndVerifySignup(page, email);
    await page.locator('.tab-btn[data-target="tab-oncourse"]').click();
    await page.locator(`#btn-mode-${mode}`).click();
    await page.locator('#btn-round-9').click();
    await page.locator('#oc-course-select').selectOption(WEST);
    await page.locator('#oc-tee-select').selectOption('Blue (Men)');
    await expect(page.locator('#oc-stat-par')).toHaveValue('35');
}

async function start(page) {
    await page.locator('#btn-oc-start').click();
    await expect(page.locator('#oncourse-hub')).toBeVisible({ timeout: 15_000 });
}

/** Hit one shot with a penalty on the hole in play, through the shot wizard. */
async function penaltyShot(page, type) {
    await page.locator('#btn-oc-track-shot').click();
    await page.locator('#btn-wizard-penalty').click();
    await page.locator(`.penalty-opt[data-type="${type}"]`).click();
    await expect(page.locator('#penalty-modal')).toBeHidden();
    await page.locator('#btn-wizard-cancel').click();
}

async function open(page, button) {
    await page.locator('#btn-oc-more').click();
    await page.locator(button).click();
}

test('Finish keeps penalties from earlier holes, after a reload and offline', async ({ page }) => {
    test.setTimeout(120_000);
    await setUp(page, 'detailed');
    await start(page);
    await penaltyShot(page, 'ob_lost'); // 1 stroke
    await page.locator('#btn-oc-next-hole').click();
    await expect(page.locator('#oc-hole-display')).toHaveText('Hole 20');
    await penaltyShot(page, 'local_rule'); // 2 strokes
    await page.locator('#btn-oc-next-hole').click();
    await expect(page.locator('#oc-hole-display')).toHaveText('Hole 21');
    await open(page, '#btn-oc-finish');
    await expect(page.locator('#sum-total-pen')).toHaveText('3');

    await page.reload();
    await expect(page.locator('#oncourse-hub')).toBeVisible({ timeout: 20_000 });
    await open(page, '#btn-oc-finish');
    await expect(page.locator('#sum-total-pen')).toHaveText('3');

    await page.locator('#btn-oc-finish-close').click();
    await page.context().setOffline(true);
    await open(page, '#btn-oc-finish');
    await expect(page.locator('#sum-total-pen')).toHaveText('3', { timeout: 20_000 });
    await page.context().setOffline(false);
});
