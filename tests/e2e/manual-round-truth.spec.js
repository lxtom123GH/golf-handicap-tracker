import { test, expect } from '@playwright/test';
import { findDocs, registerAndVerifySignup, seedPreapprovedEmail, throwawayEmail } from './helpers/emulator.js';

// WebKit can bypass request routes under service worker control. Keep the real
// SDK and its persistent cache, and let Playwright hold just the write channel.
test.use({ hasTouch: true, serviceWorkers: 'block' });

const channel = '**/*Firestore/Write/**';
const tee = 'Keperra - Old (1-18)|Yellow (Men)';
const date = '2026-08-16';
const open = page => page.locator('#btn-oc-log-past-round').click();
const submit = page => page.locator('#add-round-form button[type=submit]');
const toast = page => page.locator('#round-save-toast');
const different = page => page.getByRole('button', { name: /different round/i });
const rows = uid => findDocs('whs_rounds', 'uid', uid);

// Keep even transient success claims across retries, reload and account changes.
const observed = new WeakMap();
test.beforeEach(async ({ page }) => {
    const messages = [];
    observed.set(page, messages);
    page.on('dialog', dialog => { messages.push(dialog.message()); return dialog.dismiss(); });
    await page.exposeFunction('recordToast', text => messages.push(text));
    await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
        const el = document.getElementById('round-save-toast');
        if (!el) return;
        new MutationObserver(() => {
            if (!el.classList.contains('hidden')) window.recordToast(el.textContent);
        }).observe(el, { childList: true, attributes: true });
    }));
});

async function golfer(page) {
    const email = throwawayEmail('manual');
    await seedPreapprovedEmail(email);
    await page.goto('/');
    await page.locator('#btn-register').click();
    await page.locator('#auth-name').fill('Manual Tester');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill('e2e-password-1');
    await registerAndVerifySignup(page, email);
    const [user] = await findDocs('users', 'email', email);
    return { uid: user._id, email, messages: observed.get(page) };
}

async function fillCard(page, score = '88') {
    await page.locator('#course-select').selectOption(tee);
    await page.locator('#date').fill(date);
    await page.locator('input[value="manual-ags"]').check();
    if (score === '250') {
        // As in offline readback (c), let the real emulator rules refuse it.
        await page.locator('#score').evaluate(el => el.removeAttribute('max'));
    }
    await page.locator('#score').fill(score);
}

async function stored(uid, count = 1) {
    await expect.poll(() => rows(uid), { timeout: 30_000 }).toHaveLength(count);
    // Recheck after the first match so that a second queued write can surface.
    await new Promise(resolve => setTimeout(resolve, 1000));
    const docs = await rows(uid);
    expect(new Set(docs.map(r => r._id)).size).toBe(count);
    for (const doc of docs) {
        expect(doc).toMatchObject({ uid, adjustedGross: 88, course: tee.replace('|', ' - ') });
        expect(new Date(doc.date)).toEqual(new Date(date + 'T00:00:00'));
    }
}

test('online with the write held, then confirmed once', async ({ page }) => {
    const { uid, messages } = await golfer(page);
    await open(page);
    await fillCard(page);
    const gate = Promise.withResolvers();
    await page.route(channel, async route => { await gate.promise; await route.continue(); });
    await submit(page).click();
    try {
        await expect(page.locator('#history-tbody td strong')).toHaveText('88');
        expect(await rows(uid)).toHaveLength(0);
        expect(messages).toEqual([]);
        await expect(toast(page)).toBeHidden();
        await expect(page.locator('#score')).toBeDisabled();
        await expect(page.locator('#add-round-form')).toContainText(/not confirmed|waiting/i);
    } finally {
        gate.resolve();
    }
    await expect(toast(page)).toHaveText(/saved to your WHS record/i);
    await stored(uid);
});

test('refused card stays filled until a corrected retry', async ({ page }) => {
    const { uid, messages } = await golfer(page);
    await open(page);
    await fillCard(page, '250');
    const refusal = page.waitForEvent('console', m => m.text().includes('Cloud Save Fail (addRound)'));
    await submit(page).click();
    await refusal;
    expect(await rows(uid)).toHaveLength(0);
    expect(messages.join(' ')).not.toMatch(/round saved|will sync/i);
    await expect(page.locator('#add-round-form')).toBeVisible();
    await expect(page.locator('#add-round-form')).toContainText(/250.*Keperra.*2026-08-16/);
    await expect(page.locator('#course-select')).toHaveValue(tee);
    await expect(page.locator('#date')).toHaveValue(date);
    await expect(page.locator('#score')).toHaveValue('250');
    await page.locator('#score').fill('88');
    await submit(page).click();
    await expect(toast(page)).toHaveText(/saved to your WHS record/i);
    await stored(uid);
});

test('offline double tap and reopen keep one waiting card until reconnect', async ({ page, context }) => {
    const { uid, messages } = await golfer(page);
    await open(page);
    await fillCard(page);
    await context.setOffline(true);
    // Centre it: on a 375x667 phone the bottom tabs cover a button that is only just in view.
    await submit(page).evaluate(button => button.scrollIntoView({ block: 'center' }));
    const { x, y, width, height } = await submit(page).boundingBox();
    for (let i = 0; i < 2; i++) await page.touchscreen.tap(x + width / 2, y + height / 2);
    await expect(page.locator('#history-tbody td strong')).toHaveText('88');
    expect(await rows(uid)).toHaveLength(0);
    expect(messages.join(' ')).not.toMatch(/saved|will sync/i);
    await expect(page.locator('#add-round-container')).not.toContainText(/\bsaved\b|will sync/i);
    await page.locator('#btn-close-log-round').click();
    await open(page);
    await expect(page.locator('#score')).toHaveValue('88');
    await expect(submit(page)).toBeDisabled();
    await expect(different(page)).toBeVisible();
    await context.setOffline(false);
    await expect(toast(page)).toHaveText(/saved to your WHS record/i, { timeout: 30_000 });
    await stored(uid);
});

test('late refusal names the first card and leaves the second alone', async ({ page, context }) => {
    const { uid } = await golfer(page);
    await open(page);
    await fillCard(page, '250');
    await context.setOffline(true);
    await submit(page).click();
    await expect(page.locator('#history-tbody td strong')).toHaveText('250');
    if (await page.locator('#add-round-form').isVisible()) await different(page).click();
    else await open(page);
    await fillCard(page);
    const refusal = page.waitForEvent('console', m => m.text().includes('Cloud Save Fail (addRound)'));
    await context.setOffline(false);
    await refusal;
    expect(await rows(uid)).toHaveLength(0);
    await expect(page.locator('#add-round-form [role=status]:visible').filter({ hasText: /refused|not saved|could not save/i })).toContainText(/250.*Keperra.*2026-08-16/);
    await expect(page.locator('#score')).toHaveValue('88');
    await submit(page).click();
    await stored(uid);
});

for (const offline of [false, true]) {
    test(`two deliberate identical rounds ${offline ? 'offline' : 'online'}`, async ({ page, context }) => {
        const { uid } = await golfer(page);
        await open(page);
        await fillCard(page);
        if (offline) await context.setOffline(true);
        await submit(page).click();
        if (offline && await page.locator('#add-round-form').isVisible()) {
            await different(page).click();
        } else {
            await expect(page.locator('#add-round-container')).toBeHidden();
            await open(page);
        }
        await fillCard(page);
        await submit(page).click();
        if (offline) {
            await expect(page.locator('#history-tbody td strong')).toHaveCount(2);
            expect(await rows(uid)).toHaveLength(0);
            await context.setOffline(false);
        }
        await stored(uid, 2);
    });
}

test('reload after local commit leaves delivery to Firestore without a new claim', async ({ page }) => {
    const { uid } = await golfer(page);
    await open(page);
    await fillCard(page);
    await page.route(channel, route => route.abort());
    await submit(page).click();
    await expect(page.locator('#history-tbody td strong')).toHaveText('88');
    expect(await rows(uid)).toHaveLength(0);
    observed.get(page).length = 0; // Only messages on the new page.
    await page.reload();
    await expect(page.locator('#history-tbody td strong')).toHaveText('88');
    await expect(toast(page)).toBeHidden();
    await expect(page.locator('#add-round-container')).toBeHidden();
    expect(await rows(uid)).toHaveLength(0);
    await page.unroute(channel);
    await stored(uid);
    expect(observed.get(page)).toEqual([]);
    await expect(toast(page)).toBeHidden();
});

test('switch accounts during a queued write, then return to the owner', async ({ page }) => {
    const { uid, email } = await golfer(page);
    const logout = async () => {
        await Promise.all([page.waitForEvent('load'), page.locator('#btn-logout').click()]);
        await expect(page.locator('#auth-overlay')).toBeVisible();
    };
    await open(page);
    await fillCard(page);
    await page.route(channel, route => route.abort());
    await submit(page).click();
    await expect(page.locator('#history-tbody td strong')).toHaveText('88');
    expect(await rows(uid)).toHaveLength(0);
    if (await page.locator('#add-round-form').isVisible()) await page.locator('#btn-close-log-round').click();
    await logout();
    await page.unroute(channel);
    observed.get(page).length = 0;
    const other = await golfer(page);
    await open(page);
    await expect(page.locator('#score')).toHaveValue('');
    await expect(page.locator('#course-select')).toHaveValue('');
    await expect(toast(page)).toBeHidden();
    await expect(page.locator('#history-tbody td strong')).toHaveCount(0);
    expect(other.messages.join(' ')).not.toMatch(/88|Keperra|saved|refused/i);
    await page.locator('#btn-close-log-round').click();
    await logout();
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill('e2e-password-1');
    await page.locator('#btn-login').click();
    await expect(page.locator('#main-app')).toBeVisible();
    await stored(uid);
    expect(await rows(other.uid)).toHaveLength(0);
});
