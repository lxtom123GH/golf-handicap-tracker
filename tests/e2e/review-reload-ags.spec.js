// Review's adjusted score must survive a reload. The setup form it read par from
// comes back blank, so a 56 with a blow-up hole showed 56 instead of 50.
import { test, expect } from '@playwright/test';
import { seedPreapprovedEmail, throwawayEmail, registerAndVerifySignup } from './helpers/emulator.js';

const WEST = 'Keperra – West Course (9 holes)';

async function setUp(page, mode) {
    const email = throwawayEmail('reload-ags');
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
    await page.locator('#oc-dh-override').fill('10');
}

async function start(page) {
    await page.locator('#btn-oc-start').click();
    await expect(page.locator('#oncourse-hub')).toBeVisible({ timeout: 15_000 });
}

async function play(page, scores) {
    const card = page.locator('#oc-group-scores .compact-score-card').first();
    for (const [i, score] of scores.entries()) {
        for (let n = 0; n < score; n++) await card.locator('.btn-grid-plus').click();
        await expect(card.locator('.oc-score-value')).toHaveText(String(score));
        if (i < scores.length - 1) await page.locator('#btn-oc-next-hole').click();
    }
}

async function open(page, button) {
    await page.locator('#btn-oc-more').click();
    await page.locator(button).click();
}

test('the adjusted score is the same before and after a reload', async ({ page }) => {
    test.setTimeout(120_000);
    await setUp(page, 'simple');
    await start(page);
    await play(page, [6, 5, 5, 7, 6, 4, 5, 6, 12]); // 56; the last hole counts as 6
    const figures = page.locator('#review-content .card > div:nth-child(2) > div > div:last-child');
    await open(page, '#btn-oc-review-round');
    await expect(figures).toHaveText(['56', '13', '50']);
    await page.reload();
    await expect(page.locator('#oncourse-hub')).toBeVisible({ timeout: 20_000 });
    await open(page, '#btn-oc-review-round');
    await expect(figures).toHaveText(['56', '13', '50']);
});
