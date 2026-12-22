// Run before whs-offline-readback in a single worker. The first Firestore
// request can outlast the fixture timeout while the emulator starts.
// Retry only the idempotent invite seed. Signup and readback must pass once.
import { test, expect } from '@playwright/test';
import {
    seedPreapprovedEmail,
    throwawayEmail,
    registerAndVerifySignup,
} from './helpers/emulator.js';

test('warm-up: verify signup before offline readback', async ({ page }) => {
    const email = throwawayEmail('warmup');
    await expect(async () => {
        await seedPreapprovedEmail(email);
    }).toPass({ timeout: 30_000, intervals: [1000, 2000] });
    await page.goto('/');
    await page.locator('#btn-register').click();
    await page.locator('#auth-name').fill('Warm Up');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill('e2e-password-1');
    await registerAndVerifySignup(page, email);
    await expect(page.locator('#btn-oc-log-past-round')).toBeVisible();
});
