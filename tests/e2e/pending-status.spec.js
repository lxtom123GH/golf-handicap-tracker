import { test, expect } from '@playwright/test';
import { throwawayEmail, verifyEmulatorEmail } from './helpers/emulator.js';

test('pending card explains possible approval, then shows what remains after verification', async ({ page }) => {
    const email = throwawayEmail('pending-status');
    await page.goto('/');
    await page.locator('#btn-register').click();
    await page.locator('#auth-name').fill('Sam Green');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill('demo-password-1');
    await page.getByRole('button', { name: 'Create Account' }).click();

    const card = page.locator('#auth-pending');
    const check = card.locator('#btn-check-email');
    const resend = card.locator('#btn-resend-verification');
    await expect(check).toBeVisible();
    await expect(resend).toBeVisible();
    const before = await card.innerText();
    expect.soft(before).toMatch(/verify your email first/i);
    expect.soft(before).toMatch(/may .*need admin approval/i);
    expect.soft(before).not.toMatch(/\bsent\b/i);

    await verifyEmulatorEmail(email);
    await check.click();
    await expect(card.locator('#auth-pending-heading')).toHaveText('Account Pending');
    await expect(check).toBeHidden();
    await expect(resend).toBeHidden();
    await expect(card.locator('#btn-pending-logout')).toBeVisible();
    await expect(page.locator('#main-app')).toBeHidden();
    const after = await card.innerText();
    expect.soft(after).toMatch(/email verified/i);
    expect.soft(after).toMatch(/waiting for admin approval/i);
    expect.soft(after).toMatch(/contact .*administrator/i);
    expect.soft(after).toMatch(/reopen .*approv/i);
});
