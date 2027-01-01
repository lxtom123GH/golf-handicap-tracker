import { test, expect } from '@playwright/test';
import { findDocs, registerAndVerifySignup, seedPreapprovedEmail, throwawayEmail, writeDocFields } from './helpers/emulator.js';

test.use({ serviceWorkers: 'block' });

async function signUp(page) {
    const email = throwawayEmail('card');
    await seedPreapprovedEmail(email);
    await page.goto('/');
    await page.locator('#btn-register').click();
    await page.locator('#auth-name').fill('Jo Golfer');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill('e2e-password-1');
    await registerAndVerifySignup(page, email);
    return (await findDocs('users', 'email', email))[0]._id;
}

const open = page => page.locator('#btn-oc-log-past-round').click();
const close = page => page.locator('#btn-close-log-round').click();
const submit = page => page.locator('#add-round-form button[type=submit]').click();
const tee = 'Keperra - Old (1-18)|Yellow (Men)';
const date = '2026-08-16';
const refusal = /not saved.*Jo Golfer.*250.*Keperra.*Yellow.*2026-08-16/i;
const marker = page => page.locator('#oc-past-round-entry');
const status = page => page.locator('#add-round-form [role=status]').filter({ hasText: /250/ });

async function fill(page, score) {
    await page.locator('#course-select').selectOption(tee);
    await page.locator('#date').fill(date);
    await page.locator('input[value="manual-ags"]').check();
    if (score === '250') await page.locator('#score').evaluate(el => el.removeAttribute('max'));
    await page.locator('#score').fill(score);
}

for (const student of [false, true]) {
    test(`a closed refusal survives toast expiry and reopening, viewing ${student ? 'student' : 'self'}`, async ({ page, context }, info) => {
        const uid = await signUp(page);
        if (student) {
            await writeDocFields('users/' + uid, { isCoach: true });
            await writeDocFields('users/student-' + uid, { displayName: 'Sam Student', coaches: [uid], isApproved: true });
            await page.reload();
            await page.locator('.tab-btn[data-target="tab-whs"]').click();
            await page.locator('#player-select').selectOption('student-' + uid);
            await page.locator('.tab-btn[data-target="tab-oncourse"]').click();
        }
        await page.setViewportSize({ width: 375, height: 667 });
        await open(page);
        await fill(page, '250');
        await context.setOffline(true);
        await submit(page);
        await expect(page.locator('#history-tbody td strong')).toHaveText('250');
        await close(page);
        if (student) await expect(page.locator('#player-select')).toHaveValue('student-' + uid);
        const denied = page.waitForEvent('console', m => m.text().includes('Cloud Save Fail (addRound)'));
        await context.setOffline(false);
        await denied;
        await page.waitForTimeout(4000);
        await page.screenshot({ path: info.outputPath('closed.png') });
        expect.soft(await marker(page).innerText()).toMatch(refusal);
        for (const [width, height] of [[375, 667], [812, 375]]) {
            await page.setViewportSize({ width, height });
            await open(page);
            await expect(page.locator('#score')).toHaveValue('250');
            await page.screenshot({ path: info.outputPath(`open-${width}.png`) });
            await expect.soft(status(page)).toBeInViewport({ ratio: 0.99, timeout: 1000 });
            expect.soft(await status(page).innerText()).toMatch(refusal);
            await close(page);
        }
        expect(await findDocs('whs_rounds', 'uid', uid)).toHaveLength(0);
        await open(page);
        await page.getByRole('button', { name: /discard/i }).click({ timeout: 2000 });
        await expect(page.locator('#score')).toHaveValue('');
        await close(page);
        await expect(marker(page)).not.toContainText('250');
    });
}

test('open refusal stays through an offline retry until confirmation', async ({ page, context }) => {
    const uid = await signUp(page);
    await open(page);
    await fill(page, '250');
    await submit(page);
    await expect(page.locator('#score')).toBeEnabled();
    await expect(status(page)).toHaveText(refusal, { timeout: 3000 });
    await expect(status(page)).toBeInViewport({ ratio: 0.99 });
    await page.locator('#score').fill('88');
    await context.setOffline(true);
    await submit(page);
    await expect(page.locator('#history-tbody td strong')).toHaveText('88');
    await close(page);
    await expect(marker(page)).toContainText(refusal);
    await context.setOffline(false);
    await expect(page.locator('#round-save-toast')).toContainText(/Round saved/);
    await expect(marker(page)).not.toContainText('250');
    expect(await findDocs('whs_rounds', 'uid', uid)).toMatchObject([{ adjustedGross: 88 }]);
});

test('an earlier refusal survives another save but never follows a sign-out', async ({ page, context }) => {
    await signUp(page);
    await open(page);
    await fill(page, '250');
    await context.setOffline(true);
    await submit(page);
    await page.getByRole('button', { name: /different round/i }).click();
    await fill(page, '88');
    await context.setOffline(false);
    await expect(status(page)).toContainText(/refused|not saved/i);
    await submit(page);
    await expect(page.locator('#round-save-toast')).toContainText('Round saved');
    await expect(marker(page)).toContainText(refusal, { timeout: 2000 });
    await Promise.all([page.waitForEvent('load'), page.locator('#btn-logout').click()]);
    await expect(page.locator('#auth-overlay')).toBeVisible();
    await signUp(page);
    await expect(marker(page)).not.toContainText('250');
    await open(page);
    await expect(status(page)).toHaveCount(0);
    await expect(page.locator('#score')).toHaveValue('');
});

test('identical cards have distinct confirmations with the form open and closed', async ({ page, context }, info) => {
    const uid = await signUp(page);
    const toast = page.locator('#round-save-toast');
    for (const number of [1, 2]) {
        await open(page);
        await fill(page, '88');
        await context.setOffline(true);
        await submit(page);
        await expect(page.locator('#history-tbody td strong')).toHaveCount(number);
        if (number === 2) await close(page);
        await context.setOffline(false);
        await expect(toast).toBeVisible({ timeout: 30000 });
        await page.screenshot({ path: info.outputPath(`confirmation-${number}.png`) });
        const message = await toast.innerText();
        expect.soft(message).toMatch(/Jo Golfer.*88.*Keperra.*Yellow.*2026-08-16/);
        expect.soft(message).toContain('Card ' + number);
    }
    expect(await findDocs('whs_rounds', 'uid', uid)).toHaveLength(2);
});

test('an earlier confirmation identifies its card while the next is still open', async ({ page, context }) => {
    await signUp(page);
    await open(page);
    await fill(page, '88');
    await context.setOffline(true);
    await submit(page);
    await page.getByRole('button', { name: /different round/i }).click();
    await fill(page, '89');
    await context.setOffline(false);
    const earlier = page.locator('#add-round-form [role=status]').filter({ hasText: /saved/i });
    await expect(earlier).toBeVisible();
    expect(await earlier.innerText()).toMatch(/Card 1.*Jo Golfer.*88.*Keperra.*Yellow.*2026-08-16/);
    await expect(page.locator('#score')).toHaveValue('89');
});
