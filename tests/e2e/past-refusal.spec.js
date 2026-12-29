import { test, expect } from '@playwright/test';
import { findDocs, registerAndVerifySignup, seedPreapprovedEmail, throwawayEmail, writeDocFields } from './helpers/emulator.js';

test.use({ serviceWorkers: 'block', viewport: { width: 375, height: 667 } });

const open = page => page.locator('#btn-oc-log-past-round').click();
const close = page => page.locator('#btn-close-log-round').click();
const submit = page => page.locator('#add-round-form button[type=submit]').click();
const moveOn = page => page.getByRole('button', { name: /different round/i }).click();
const warnings = page => page.locator('#add-round-form [role=status]').filter({ hasText: /Not saved/ });
const tee = 'Keperra - Old (1-18)|Yellow (Men)';

async function startCard(page, name = 'Jo Golfer') {
    const email = throwawayEmail('refusal');
    await seedPreapprovedEmail(email);
    await page.goto('/');
    await page.locator('#btn-register').click();
    await page.locator('#auth-name').fill(name);
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill('e2e-password-1');
    await registerAndVerifySignup(page, email);
    await open(page);
    return (await findDocs('users', 'email', email))[0]._id;
}

async function fill(page, score, date = '2026-08-16') {
    // Choose the mode before the date lookup can move the controls.
    await page.locator('input[value="manual-ags"]').check();
    await page.locator('#course-select').selectOption(tee);
    await page.locator('#date').fill(date);
    if (score === '250') await page.locator('#score').evaluate(el => el.removeAttribute('max'));
    await page.locator('#score').fill(score);
}

for (const count of [1, 3]) {
    test(`live round with ${count} refusals keeps the details reachable`, async ({ page, context }, info) => {
        const name = 'Alexandra ' + 'Longsurname'.repeat(8);
        const uid = await startCard(page, name);
        await context.setOffline(true);
        for (let i = 0; i < count; i++) {
            if (i) await moveOn(page);
            await fill(page, '250', '2026-08-' + (16 + i));
            await submit(page);
        }
        await context.setOffline(false);
        await expect(warnings(page)).toHaveCount(count);
        await close(page);
        expect(await findDocs('whs_rounds', 'uid', uid)).toHaveLength(0);
        await page.locator('#btn-mode-simple').click();
        await page.locator('#btn-round-9').click();
        await page.locator('#oc-course-select').selectOption({ label: 'Keperra – North Course (9 holes)' });
        await page.locator('#btn-oc-start').click();
        await expect(page.locator('body')).toHaveClass(/play-mode/);

        const toggle = page.locator('#btn-oc-score-sheet');
        const summary = page.getByRole('button', { name: count + (count === 1 ? ' past round not saved' : ' past rounds not saved') });
        for (const [width, height] of [[375, 667], [812, 375]]) {
            await page.setViewportSize({ width, height });
            for (const sheet of [false, true]) {
                if (sheet) await toggle.click();
                await expect(toggle).toHaveAttribute('aria-expanded', String(sheet));
                if (sheet) await expect(page.locator('#oc-scoring-notice')).toBeVisible();
                await page.screenshot({ path: info.outputPath(`live-${width}-${sheet}.png`), scale: 'css' });
                await expect.soft(summary).toBeInViewport({ ratio: 1, timeout: 1000 });
                if (!await summary.isVisible()) continue;
                expect(await summary.evaluate(el => getComputedStyle(el).backgroundColor)).toMatch(/^rgb\(/);
                const overlaps = await summary.evaluate(el => {
                    const a = el.getBoundingClientRect();
                    const controls = '#oc-score-sheet, #play-rail-left button, .oc-strip, #oc-bottom-nav, .tabs-container';
                    return [...document.querySelectorAll(controls)].filter(other => {
                        const b = other.getBoundingClientRect();
                        return b.width && b.height && getComputedStyle(other).visibility === 'visible'
                            && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
                    }).map(other => other.id || other.className);
                });
                expect(overlaps).toEqual([]);
                await page.locator('.is-primary .btn-grid-plus').click({ trial: true });
                await summary.click();
                await expect(warnings(page)).toHaveCount(count);
                await expect(warnings(page).first()).toBeInViewport();
                await expect(warnings(page).first()).toContainText(name);
                await close(page);
            }
            await toggle.click();
            await page.locator('#btn-oc-more').click();
            await page.locator('#btn-oc-finish').click({ trial: true });
            await page.locator('#btn-oc-more').click();
        }
    });
}

test('overwriting a refused 88 with 95 on a different day keeps the 88 warning', async ({ page }) => {
    const uid = await startCard(page);
    await fill(page, '88');
    await writeDocFields('users/' + uid, { isApproved: false });
    await submit(page);
    const first = /Card 1.*88.*2026-08-16/;
    await expect(warnings(page)).toContainText(first);
    await writeDocFields('users/' + uid, { isApproved: true });
    await page.locator('#date').fill('2026-08-20');
    await page.locator('#score').fill('95');
    await submit(page);
    await expect(page.locator('#round-save-toast')).toContainText(/Round saved.*95.*2026-08-20/);
    expect(await findDocs('whs_rounds', 'uid', uid)).toMatchObject([{ adjustedGross: 95 }]);
    await expect.soft(page.locator('#oc-past-round-entry')).toContainText(first, { timeout: 1000 });
    await open(page);
    await expect(warnings(page)).toContainText(first, { timeout: 1000 });
    await page.getByRole('button', { name: /discard/i }).click();
    await expect(warnings(page)).toHaveCount(0);
});

test('a changed tee gets its own refusal and correcting its score clears only that one', async ({ page }) => {
    const uid = await startCard(page);
    await fill(page, '250');
    await submit(page);
    await expect(warnings(page)).toContainText(/Card 1.*Yellow/);
    await page.locator('#course-select').selectOption(tee.replace('Yellow', 'Blue'));
    await submit(page);
    await expect(warnings(page)).toHaveText([/Card 2.*Blue/, /Card 1.*Yellow/], { timeout: 3000 });
    await page.locator('#score').fill('87');
    await submit(page);
    await expect(page.locator('#round-save-toast')).toContainText(/Round saved.*Card 2.*87.*Blue/);
    await open(page);
    await expect(warnings(page)).toHaveText([/Card 1.*Yellow/]);
    expect(await findDocs('whs_rounds', 'uid', uid)).toMatchObject([{ adjustedGross: 87 }]);
});

test('explicitly starting another card keeps a refusal even on the same day and tee', async ({ page }) => {
    const uid = await startCard(page);
    await fill(page, '250');
    await submit(page);
    await expect(warnings(page)).toContainText(/Card 1.*250/);
    await expect(page.getByRole('button', { name: /different round/i })).toBeVisible({ timeout: 1000 });
    await moveOn(page);
    await fill(page, '92');
    await submit(page);
    await expect(page.locator('#round-save-toast')).toContainText(/Round saved.*Card 2.*92/);
    await open(page);
    await expect(warnings(page)).toHaveText([/Card 1.*250/]);
    expect(await findDocs('whs_rounds', 'uid', uid)).toMatchObject([{ adjustedGross: 92 }]);
});

test('re-entering a late refusal as a new card explains when to discard the notice', async ({ page, context }) => {
    const uid = await startCard(page);
    await fill(page, '88');
    await context.setOffline(true);
    await submit(page);
    await moveOn(page);
    await writeDocFields('users/' + uid, { isApproved: false });
    await context.setOffline(false);
    await expect(warnings(page)).toContainText(/Card 1.*88/);
    await writeDocFields('users/' + uid, { isApproved: true });
    await fill(page, '88');
    await submit(page);
    await expect(page.locator('#round-save-toast')).toContainText(/Round saved.*Card 2.*88/);
    expect(await findDocs('whs_rounds', 'uid', uid)).toMatchObject([{ adjustedGross: 88 }]);
    await open(page);
    await expect(warnings(page)).toContainText(/Card 1.*88.*once.*saved.*discard this notice/i, { timeout: 1000 });
});
