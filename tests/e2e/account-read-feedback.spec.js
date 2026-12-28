import { test, expect } from '@playwright/test';
import {
    FIRESTORE_PORT, seedUxHarnessFixtures, UX_HARNESS_PERSONAS, UX_HARNESS_PASSWORD
} from './helpers/emulator.js';

test('a failed account read explains how to retry with the signed-in session', async ({ page }) => {
    await seedUxHarnessFixtures();
    // Keep the service worker from taking over the simulated outage.
    await page.route('**/sw.js', route => route.abort());
    const firestore = `http://127.0.0.1:${FIRESTORE_PORT}/**`;
    await page.route(firestore, route => route.abort());
    await page.goto('/');
    await page.locator('#auth-email').fill(UX_HARNESS_PERSONAS.player.email);
    await page.locator('#auth-password').fill(UX_HARNESS_PASSWORD);
    await page.locator('#btn-login').click();

    const message = page.locator('#auth-error');
    await expect(message).toBeVisible({ timeout: 25000 });
    await expect(page.locator('#main-app')).toBeHidden();
    await expect(page.locator('#auth-pending')).toBeHidden();
    await expect(message).toContainText(/reload the page/i);

    await page.unroute(firestore);
    await page.reload();
    await expect(page.locator('#main-app')).toBeVisible({ timeout: 20000 });
    await expect(page.locator('#auth-overlay')).toBeHidden();
});
