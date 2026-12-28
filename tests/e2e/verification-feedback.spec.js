import { test, expect } from '@playwright/test';
import { throwawayEmail, verifyEmulatorEmail } from './helpers/emulator.js';

test('a failed verification request is visible on the pending card until the player resends', async ({ page }) => {
    const email = throwawayEmail('verification-failed');
    // Intercept the first request even if the service worker would take over.
    await page.route('**/sw.js', route => route.abort());
    await page.route(/accounts:sendOobCode/, route => route.abort());
    await page.goto('/');
    await page.locator('#btn-register').click();
    await page.locator('#auth-name').fill('Sam Green');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill('demo-password-1');
    await page.getByRole('button', { name: 'Create Account' }).click();

    const feedback = page.locator('#auth-pending-feedback');
    await expect(page.locator('#auth-pending')).toBeVisible();
    await expect(feedback).toBeVisible();
    await expect(feedback).toContainText(/resend verification email/i);
    await expect(feedback).not.toContainText(/email sent/i);
    await expect(page.locator('#main-app')).toBeHidden();

    await page.unroute(/accounts:sendOobCode/);
    await page.locator('#btn-resend-verification').click();
    await expect(feedback).toContainText('Verification email sent');
    await verifyEmulatorEmail(email);
    await page.locator('#btn-check-email').click();
    await expect(page.locator('#auth-pending-heading')).toHaveText('Account Pending');
    await expect(feedback).toBeHidden();
});
