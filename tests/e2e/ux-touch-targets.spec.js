import { expect, test } from '@playwright/test';
import { seedUxHarnessFixtures, UX_HARNESS_PERSONAS, UX_HARNESS_PASSWORD } from './helpers/emulator.js';

test.beforeAll(seedUxHarnessFixtures);

async function signIn(page, role) {
    await page.goto('/');
    await page.locator('#auth-email').fill(UX_HARNESS_PERSONAS[role].email);
    await page.locator('#auth-password').fill(UX_HARNESS_PASSWORD);
    await page.locator('#btn-login').click();
    await expect(page.locator('#main-app')).toBeVisible();
}

async function expectTouchTargets(controls) {
    const sizes = await controls.evaluateAll(elements => elements.map(el => {
        const { width, height } = el.getBoundingClientRect();
        return { control: el.id || el.textContent.trim(), width, height };
    }));
    expect(sizes.length).toBeGreaterThan(0);
    expect(sizes.filter(s => s.width < 44 || s.height < 44)).toEqual([]);
}

test('account actions are reachable at touch size on login and registration', async ({ page }) => {
    await page.goto('/');
    const card = page.locator('#auth-overlay');
    await expect(card).toBeVisible();
    await expectTouchTargets(card.locator('button:visible, a:visible'));
    await page.locator('#btn-register').click();
    await expectTouchTargets(card.locator('button:visible, a:visible'));
    await page.locator('#link-back-login').click();
    await expect(page.locator('#btn-login')).toBeVisible();
});

test('the signed-in account bar and role navigation keep a full touch target', async ({ page }) => {
    await signIn(page, 'admin');
    await expect(page.locator('#tab-btn-admin')).toBeVisible();
    await expectTouchTargets(page.locator('#btn-logout, .tabs-container button:visible'));
    await page.locator('#tab-btn-settings').click();
    await expect(page.locator('#tab-settings')).toBeVisible();
    await expect(page.locator('#main-app')).toBeInViewport();
});
