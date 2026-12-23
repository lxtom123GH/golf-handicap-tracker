import { test, expect } from '@playwright/test';
import { seedPreapprovedEmail, throwawayEmail, registerAndVerifySignup } from './helpers/emulator.js';

test('Finish includes penalty strokes logged before the golfer moved to the next hole', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('golf.shotEntry', 'map'));
    const email = throwawayEmail('round-penalties');
    await seedPreapprovedEmail(email);
    await page.goto('/');
    await page.locator('#btn-register').click();
    await page.locator('#auth-name').fill('Penalty Test Golfer');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill('e2e-password-1');
    await registerAndVerifySignup(page, email);

    await page.locator('.tab-btn[data-target="tab-oncourse"]').click();
    await page.locator('#btn-mode-detailed').click();
    await page.locator('#btn-round-18').click();
    await page.locator('#oc-course-select').selectOption({ label: 'Ashgrove GC' });
    await page.locator('#btn-oc-start').click();
    await expect(page.locator('body')).toHaveClass(/play-quick/);
    await page.locator('#btn-oc-track-shot').click();
    await page.locator('#btn-wizard-penalty').click();
    await page.locator('.penalty-opt[data-type="local_rule"]').click();
    await expect(page.locator('#penalty-modal')).toBeHidden();
    await page.locator('#btn-wizard-cancel').click();
    await page.locator('#btn-oc-next-hole').click();
    await expect(page.locator('#oc-hole-display')).toHaveText('Hole 2');
    await page.locator('#btn-oc-more').click();
    await page.locator('#btn-oc-finish').click();
    await expect(page.locator('#sum-total-shots')).toHaveText('3');
    await expect(page.locator('#sum-total-pen')).toHaveText('2');
});
