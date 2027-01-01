import { expect } from '@playwright/test';
import { registerAndVerifySignup, seedPreapprovedEmail, throwawayEmail } from './emulator.js';

// McLeod has no map. Leave card preferences at their defaults unless testing Fast.
export async function startWithPastRound(page, { refused, fast = false }) {
    const email = throwawayEmail('card-notices');
    await seedPreapprovedEmail(email);
    await page.goto('/');
    await page.locator('#btn-register').click();
    await page.locator('#auth-name').fill('Robin Golfer');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill('e2e-password-1');
    await registerAndVerifySignup(page, email);
    await page.locator('#btn-mode-simple').click();
    await page.locator('#btn-round-18').click();
    await page.locator('#oc-course-select').selectOption('McLeod GC');
    await page.locator('#oc-dh-override').fill('12');
    await page.locator('#oc-guest-name').fill('Kit Guest');
    await page.locator('#btn-oc-add-guest').press('Enter');
    await expect(page.locator('#oc-players-list')).toContainText('Kit Guest');
    await page.locator('.player-hc-input').fill('9');
    await page.locator('.player-hc-input').blur();
    await page.locator('#btn-oc-log-past-round').click();
    await page.locator('input[value="manual-ags"]').check();
    await page.locator('#course-select').selectOption('Keperra - Old (1-18)|Yellow (Men)');
    await page.locator('#date').fill('2026-08-16');
    if (refused) await page.locator('#score').evaluate(el => el.removeAttribute('max'));
    await page.locator('#score').fill(refused ? '250' : '88');
    await page.context().setOffline(true);
    await page.locator('#add-round-form button[type=submit]').click();
    await expect(page.getByRole('button', { name: /different round/i })).toBeVisible();
    await page.locator('#btn-close-log-round').click();
    if (fast) await page.locator('#btn-oc-setup-fast-card').click();
    await page.locator('#btn-oc-start').click();
    await expect(page.locator('#oc-group-scores .btn-grid-plus')).toHaveCount(2);
    await expect(page.locator('body')).not.toHaveClass(/play-mode/);
    await expect(page.locator('#btn-oc-fast-card')).toHaveAttribute('aria-pressed', String(fast));
}
