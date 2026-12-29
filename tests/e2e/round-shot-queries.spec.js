// Real rules, real queries: Review lists your logged shots, and Stat Analysis finishes.
// Both used to ask for every shot in the round, which the rules refuse.
import { test, expect } from '@playwright/test';
import { seedPreapprovedEmail, throwawayEmail, registerAndVerifySignup } from './helpers/emulator.js';

// WebKit skips page.route on a page its service worker controls, so the AI stub would miss.
test.use({ serviceWorkers: 'block' });

const WEST = 'Keperra – West Course (9 holes)';

async function setUp(page, mode) {
    await page.addInitScript(() => localStorage.setItem('golf.shotEntry', 'map'));
    const email = throwawayEmail('shot-reads');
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

test('Review shows the shot history and Stat Analysis finishes', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    // Never reach a real AI provider: answer the coach call here.
    await page.route('**/analyzeRoundStats', route => route.fulfill({
        status: 200, contentType: 'application/json', body: JSON.stringify({ result: { answer: 'Stubbed coach.' } }),
        headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' },
    }));
    await setUp(page, 'detailed');
    await start(page);
    await penaltyShot(page, 'ob_lost');
    await open(page, '#btn-oc-review-round');
    await expect(page.locator('#review-content summary')).toHaveText('View Shot History (1)');
    await page.locator('#review-content summary').click();
    await expect(page.locator('#review-content details')).toContainText('H19 S1');
    await testInfo.attach('review', { body: await page.screenshot(), contentType: 'image/png' });
    await page.locator('#btn-review-finished').click();
    // Keep the logged shot and complete the other eight holes before Save.
    for (let h = 2; h <= 9; h++) {
        await page.locator('#btn-oc-next-hole').click();
        await page.locator('#oc-group-scores .btn-grid-plus').first().evaluate(b => b.click());
    }
    await open(page, '#btn-oc-finish');
    await page.locator('#btn-oc-save-whs').click();
    await expect(page.locator('#locker-room-msg')).toHaveText('Round Saved Successfully', { timeout: 30_000 });
    await page.locator('#btn-post-analyze').click();
    await expect(page.locator('#stat-analysis-results')).toContainText('Primary Shape');
    await expect(page.locator('#ai-coach-feedback')).toContainText('Stubbed coach.');
});
