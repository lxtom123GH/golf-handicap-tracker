import { test, expect } from '@playwright/test';
import { findDocs, registerAndVerifySignup, seedPreapprovedEmail, throwawayEmail } from './helpers/emulator.js';

test.use({ hasTouch: true, serviceWorkers: 'block', viewport: { width: 375, height: 667 } });

async function start(page, players, refused, bottom) {
    const email = throwawayEmail('steady');
    await seedPreapprovedEmail(email);
    await page.goto('/');
    await page.locator('#btn-register').click();
    await page.locator('#auth-name').fill('Jo Golfer');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill('e2e-password-1');
    await registerAndVerifySignup(page, email);
    await page.locator('#btn-mode-simple').click();
    await page.locator('#btn-round-9').click();
    await page.locator('#oc-course-select').selectOption({ label: 'Keperra – North Course (9 holes)' });
    if (!bottom) await page.locator('#oc-dh-override').fill('10');
    for (let i = 1; i < players; ++i) {
        const name = bottom ? 'Alexandra Longsurname Featherstonehaugh Guest ' : 'Guest ';
        await page.locator('#oc-guest-name').fill(name + i);
        // Keep setup independent of scrolling as the guest list grows.
        await page.locator('#btn-oc-add-guest').press('Enter');
        await expect(page.locator('#oc-players-list')).toContainText('Guest ' + i);
    }
    await page.locator('#btn-oc-log-past-round').click();
    await page.context().setOffline(true);
    const different = page.getByRole('button', { name: /different round/i });
    for (let i = 0; i < (refused || 1); ++i) {
        if (i) await different.click();
        await page.locator('input[value="manual-ags"]').check();
        await page.locator('#course-select').selectOption('Keperra - Old (1-18)|Yellow (Men)');
        await page.locator('#date').fill('2026-08-' + (16 + i));
        if (refused) await page.locator('#score').evaluate(el => el.removeAttribute('max'));
        await page.locator('#score').fill(refused ? '250' : '85');
        if (refused !== 1) {
            await page.locator('#add-round-form button[type=submit]').click();
            await expect(different).toBeVisible();
        }
    }
    await page.locator('#btn-close-log-round').click();
    await page.locator('#btn-oc-setup-fast-card').click();
    await page.locator('#btn-oc-start').click();
    await expect(page.locator('#oc-group-scores .btn-grid-plus')).toHaveCount(players);
    return (await findDocs('users', 'email', email))[0]._id;
}

for (const [width, height, group] of [[375, 667, 3], [390, 844, 2], [812, 375, 4]]) {
    for (const bottom of [false, true]) for (const refused of (bottom ? [0, 1, 3] : [0, 1])) {
        test(`Fast card ${width} ${bottom ? 'bottom' : 'top'} ${refused} refused`, async ({ page, context }, info) => {
            test.setTimeout(90000);
            const players = bottom ? 4 : group;
            const uid = await start(page, players, refused, bottom);
            await page.setViewportSize({ width, height });
            const scroll = await page.locator('#tab-oncourse').evaluate((el, end) => {
                el.scrollTop = end ? el.scrollHeight : 0;
                return el.scrollTop;
            }, bottom);
            if (bottom) expect(scroll).toBeGreaterThan(0);
            const plus = page.locator('#oc-group-scores .btn-grid-plus');
            const scores = () => page.locator('#oc-group-scores .oc-score-value').evaluateAll(els => els.map(el => +el.textContent));
            const marker = page.getByRole('button', { name: /past rounds? not saved/ });
            const toast = page.locator('#round-save-toast');
            const banner = page.locator('#offline-banner');
            const index = bottom ? players - 1 : 0;
            const button = plus.nth(index);
            const shot = label => page.screenshot({ path: info.outputPath(label + '.png'), scale: 'css' });

            // Keep the pointer at the same screen coordinates through the change.
            async function hold(label, change) {
                const before = await button.boundingBox();
                const initial = await scores();
                const x = before.x + before.width / 2, y = before.y + before.height / 2;
                expect(await button.evaluate((el, [x, y]) => document.elementFromPoint(x, y) === el, [x, y])).toBe(true);
                await page.mouse.move(x, y);
                await page.mouse.down();
                await change();
                const during = await button.boundingBox();
                await shot(label);
                await page.mouse.up();
                const after = await button.boundingBox();
                const actual = await scores();
                console.log(JSON.stringify({ label, scroll, index, before, during, after, initial, actual }));
                expect.soft(during, label).toEqual(before);
                expect.soft(after, label).toEqual(before);
                expect.soft(actual, label).toEqual(initial.map((n, i) => n + Number(i === index)));
            }

            await shot('before');
            await expect(marker).toHaveCount(0);
            if (refused === 1) await hold('pending', async () => {
                // Fast card hides the opener. Submit the prepared form without opening a modal over the press.
                await page.locator('#add-round-form').evaluate(form => form.requestSubmit());
                await expect(page.locator('#add-round-form')).toContainText('Not confirmed yet');
            });
            await hold(refused ? 'refusal' : 'save', async () => {
                await context.setOffline(false);
                if (refused) await expect(marker).toContainText(refused + ' past round', { timeout: 30000 });
                else {
                    await expect(toast).toContainText('Round saved', { timeout: 30000 });
                    await expect(toast).toBeVisible();
                }
            });
            if (!refused) {
                await hold('fade', () => expect(toast).toBeHidden());
                expect(await findDocs('whs_rounds', 'uid', uid)).toMatchObject([{ adjustedGross: 85 }]);
                return;
            }

            for (const offline of [true, false]) {
                await hold(offline ? 'drop' : 'return', async () => {
                    await context.setOffline(offline);
                    await expect(banner).toBeVisible({ visible: offline });
                });
                await expect(marker).toBeInViewport({ ratio: 1 });
            }
            // Fixed coordinates, including taps while the banner appears and disappears.
            const { x, y, width: w, height: h } = await button.boundingBox();
            const initial = await scores();
            for (let i = 0; i < 10; ++i) {
                if (i === 3 || i === 7) await context.setOffline(i === 3);
                await page.touchscreen.tap(x + w / 2, y + h / 2);
            }
            const actual = await scores();
            console.log(JSON.stringify({ label: 'rapid', index, initial, actual }));
            expect.soft(actual).toEqual(initial.map((n, i) => n + (i === index ? 10 : 0)));
            expect(await findDocs('whs_rounds', 'uid', uid)).toHaveLength(0);
        });
    }
}
