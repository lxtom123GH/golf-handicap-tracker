import { test, expect } from '@playwright/test';
import { findDocs, seedUxHarnessFixtures, UX_HARNESS_PERSONAS as personas,
    UX_HARNESS_PASSWORD, writeDocFields } from '../../../tests/e2e/helpers/emulator.js';
import { measure } from './measure.js';

test.beforeAll(async () => {
    await seedUxHarnessFixtures();
    const [player] = await findDocs('users', 'email', personas.player.email);
    const [coach] = await findDocs('users', 'email', personas.coach.email);
    await writeDocFields('users/' + player._id, { coaches: [coach._id] });
});

async function login(page, role) {
    await page.locator('#auth-email').fill(personas[role].email);
    await page.locator('#auth-password').fill(UX_HARNESS_PASSWORD);
    await page.locator('#btn-login').click();
    await expect(page.locator(role === 'pending' ? '#auth-pending' : '#main-app')).toBeVisible();
}

async function tab(page, name) {
    await page.locator('.tab-btn[data-target="tab-' + name + '"]').click();
    await expect(page.locator('#tab-' + name)).toBeVisible();
}

function journey(name, run) {
    test(name, async ({ page }, info) => {
        test.setTimeout(150_000);
        const audit = await measure(page, info, name);
        try { await run(page, audit); } finally { await audit.finish(); }
    });
}

journey('visitor', async (page, { step, screen }) => {
    await step('Wait for startup and reach Login', async () => {
        let release;
        const ready = new Promise(resolve => { release = resolve; });
        await page.route('**/assets/*.js', async route => { await ready; await route.continue(); });
        await page.goto('/', { waitUntil: 'commit' });
        try { await expect(page.locator('#app-loading-cloak')).toBeVisible(); } finally { release(); }
        await expect(page.locator('#app-loading-cloak')).toBeHidden();
    });
    await screen('login');
    await step('Open registration and return to Login', async () => {
        await page.locator('#btn-register').click();
        await expect(page.locator('#auth-name')).toBeVisible();
        await screen('register');
        await page.locator('#link-back-login').click();
        await expect(page.locator('#auth-name')).toBeHidden();
    });
    await step('Correct an invalid reset address and cancel', async () => {
        await page.locator('#link-forgot-password').click();
        const email = page.locator('#forgot-email');
        await email.fill('missing-domain');
        await page.locator('#forgot-password-form button').click();
        await expect(email).toBeFocused();
        expect(await email.evaluate(e => e.validity.typeMismatch)).toBe(true);
        await email.fill(personas.player.email);
        expect(await email.evaluate(e => e.validity.valid)).toBe(true);
        await page.locator('#link-forgot-password').click();
        await expect(email).toBeHidden();
    });
});

journey('pending', async (page, { step, screen }) => {
    await page.goto('/');
    await step('Inspect approval status and restricted content', async () => {
        await login(page, 'pending');
        await expect(page.locator('#auth-pending-heading')).toHaveText('Account Pending');
        await expect(page.locator('#main-app')).toBeHidden();
    });
    await screen('pending');
    await step('Reload and recheck approval status', async () => {
        await page.reload();
        await expect(page.locator('#auth-pending-message')).toContainText('waiting for admin approval');
        await expect(page.locator('#main-app')).toBeHidden();
    });
    await step('Leave the approval screen and return to Login', async () => {
        await page.locator('#btn-pending-logout').click();
        await expect(page.locator('#btn-login')).toBeVisible();
    });
});

journey('player', async (page, { step, screen }) => {
    await page.goto('/');
    await step('Recover from an incorrect password', async () => {
        await page.locator('#auth-email').fill(personas.player.email);
        await page.locator('#auth-password').fill('incorrect-demo-entry');
        await page.locator('#btn-login').click();
        await expect(page.locator('#auth-error')).toBeVisible();
        await login(page, 'player');
        await expect(page.locator('#tab-btn-admin')).toBeHidden();
        await expect(page.locator('#tab-btn-coach')).toBeHidden();
    });
    await step('Go from empty history to round setup', async () => {
        await tab(page, 'whs');
        await expect(page.locator('#empty-state')).toBeVisible();
        await screen('handicap');
        await tab(page, 'oncourse');
        await expect(page.locator('#btn-mode-simple')).toBeVisible();
        await screen('setup');
    });
    await step('Go offline and reconnect without reloading', async () => {
        await page.context().setOffline(true);
        await expect(page.locator('#offline-banner')).toBeVisible();
        await page.context().setOffline(false);
        await expect(page.locator('#offline-banner')).toBeHidden();
        await expect(page.locator('#btn-mode-simple')).toBeEnabled();
    });
});

journey('coach', async (page, { step, screen }) => {
    await page.goto('/');
    await login(page, 'coach');
    const view = page.locator('.coach-roster-card').filter({ hasText: personas.player.name }).getByRole('button', { name: 'View' });
    await step('Find the linked athlete on the roster', async () => {
        await tab(page, 'coach');
        await expect(view).toBeVisible();
        await expect(page.locator('#tab-btn-admin')).toBeHidden();
        await screen('roster');
    });
    await step('Inspect the athlete and return to the same roster', async () => {
        await view.click();
        await expect(page.locator('#coach-player-view')).toBeVisible();
        await screen('athlete');
        await page.locator('#btn-coach-back').click();
        await expect(view).toBeVisible();
    });
    await step('Switch to personal practice and reopen the roster', async () => {
        await tab(page, 'practice');
        await tab(page, 'coach');
        await expect(view).toBeVisible();
    });
});

journey('admin', async (page, { step, screen }) => {
    await page.goto('/');
    await login(page, 'admin');
    const row = page.locator('#admin-users-list tr').filter({ hasText: personas.pending.email });
    await step('Inspect a pending user without changing approval', async () => {
        await tab(page, 'admin');
        await expect(row).toBeVisible();
        await expect(row.getByRole('checkbox').first()).not.toBeChecked();
        await screen('users');
    });
    await step('Correct an invalid invite address without submitting it', async () => {
        const email = page.locator('#admin-new-email');
        await email.fill('missing-domain');
        await page.locator('#admin-preapprove-form button').click();
        await expect(email).toBeFocused();
        expect(await email.evaluate(e => e.validity.typeMismatch)).toBe(true);
        await email.fill('synthetic@example.invalid');
        expect(await email.evaluate(e => e.validity.valid)).toBe(true);
        await email.fill('');
        await expect(page.locator('#admin-emails-list')).toBeEmpty();
    });
    await step('Return from settings and recheck pending approval', async () => {
        await tab(page, 'settings');
        await tab(page, 'admin');
        await expect(row.getByRole('checkbox').first()).not.toBeChecked();
    });
});
