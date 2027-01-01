import { test, expect } from '@playwright/test';
import { findDocs, registerAndVerifySignup, seedPreapprovedEmail, throwawayEmail } from './helpers/emulator.js';

test.use({ hasTouch: true, serviceWorkers: 'block', viewport: { width: 375, height: 667 } });
const sizes = [[375, 667, 3], [390, 844, 2], [812, 375, 4]];
const longName = 'Alexandra ' + 'Longsurname'.repeat(8);

async function register(page, name) {
    const email = throwawayEmail('fast-refusal');
    await seedPreapprovedEmail(email);
    await page.locator('#btn-register').click();
    await page.locator('#auth-name').fill(name);
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill('e2e-password-1');
    await registerAndVerifySignup(page, email);
    return (await findDocs('users', 'email', email))[0]._id;
}

async function checkMarker(marker) {
    const result = await marker.evaluate(async el => {
        // A scrolled-out name still has a bounding box. Measure only its unclipped part.
        const visible = await new Promise(resolve => {
            const observer = new IntersectionObserver(entries => {
                observer.disconnect();
                resolve(entries);
            });
            document.querySelectorAll('button, .oc-card-name, .oc-score-btns, #oc-scoring-notice, [role=status]')
                .forEach(other => observer.observe(other));
        });
        const a = el.getBoundingClientRect();
        const inside = a.left >= 0 && a.top >= 0 && a.right <= innerWidth && a.bottom <= innerHeight;
        const onTop = [0.1, 0.5, 0.9].every(x => [0.2, 0.5, 0.8].every(y =>
            document.elementFromPoint(a.left + x * a.width, a.top + y * a.height) === el));
        const covered = visible.filter(({ target, intersectionRect: b }) => {
            if (target === el || !b.width || !b.height) return false;
            const l = Math.max(a.left, b.left), r = Math.min(a.right, b.right);
            const t = Math.max(a.top, b.top), bottom = Math.min(a.bottom, b.bottom);
            if (l >= r || t >= bottom) return false;
            // Content can already be behind the opaque sticky header.
            const stack = document.elementsFromPoint((l + r) / 2, (t + bottom) / 2);
            return stack[1] !== el.closest('.oc-strip') || !stack.includes(target);
        }).map(({ target }) => target.id || target.className);
        return { inside, onTop, covered, y: [a.top, a.bottom] };
    });
    expect(result, JSON.stringify(result)).toMatchObject({ inside: true, onTop: true, covered: [] });
}

for (const count of [1, 3]) for (const [width, height, players] of sizes) {
    test(`Fast card reconnect with ${players} players and ${count} refused`, async ({ page, context }, info) => {
        test.setTimeout(90000);
        await page.goto('/');
        const name = players === 3 && count === 1 ? 'Jo Golfer' : longName;
        const uid = await register(page, name);
        await page.locator('#btn-mode-simple').click();
        await page.locator('#btn-round-9').click();
        await page.locator('#oc-course-select').selectOption({ label: 'Keperra – North Course (9 holes)' });
        for (let i = 1; i < players; i++) {
            await page.locator('#oc-guest-name').fill('Guest ' + i);
            await page.locator('#btn-oc-add-guest').click();
            await expect(page.locator('#oc-players-list')).toContainText('Guest ' + i);
        }
        await page.locator('#btn-oc-log-past-round').click();
        await context.setOffline(true);
        for (let i = 0; i < count; i++) {
            if (i) await page.getByRole('button', { name: /different round/i }).click();
            await page.locator('input[value="manual-ags"]').check();
            await page.locator('#course-select').selectOption('Keperra - Old (1-18)|Yellow (Men)');
            await page.locator('#date').fill('2026-08-' + (16 + i));
            // Queue a real write outside the allowed score range.
            await page.locator('#score').evaluate(el => el.removeAttribute('max'));
            await page.locator('#score').fill('250');
            await page.locator('#add-round-form button[type=submit]').click();
            await expect(page.getByRole('button', { name: /different round/i })).toBeVisible();
        }
        await page.locator('#btn-close-log-round').click();
        await page.locator('#btn-oc-setup-fast-card').click();
        await page.locator('#btn-oc-start').click();
        const scores = page.locator('#oc-group-scores .btn-grid-plus');
        await expect(scores).toHaveCount(players);
        const marker = page.getByRole('button', { name: /past rounds? not saved/ });
        const toast = page.locator('#round-save-toast');
        await expect(marker).toHaveCount(0);
        await expect(toast).toBeHidden();

        await page.setViewportSize({ width, height });
        const tab = page.locator('#tab-oncourse');
        const score = count === 1 ? scores.first() : scores.last();
        await score.evaluate(el => el.scrollIntoView({ block: 'center' }));
        const before = await score.boundingBox();
        const strip = await page.locator('#oc-exit-bar').boundingBox();
        await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
        await page.mouse.down();
        await score.focus();
        await context.setOffline(false);
        await expect(marker).toHaveText(count + (count === 1 ? ' past round not saved' : ' past rounds not saved'), { timeout: 30000 });
        await expect(score).toBeFocused();
        expect(await score.boundingBox()).toEqual(before);
        expect(await page.locator('#oc-exit-bar').boundingBox()).toEqual(strip);
        const shot = file => page.screenshot({ path: info.outputPath(file + '.png'), scale: 'css' });
        await shot('arrival');
        await checkMarker(marker);
        await page.mouse.up();
        await expect(page.locator('.oc-score-value').nth(count === 1 ? 0 : players - 1)).toHaveText('1');
        for (const [width, height] of sizes) {
            await page.setViewportSize({ width, height });
            for (const end of [true, false]) {
                await tab.evaluate((el, end) => el.scrollTop = end ? el.scrollHeight : 0, end);
                await shot(width + (end ? '-bottom' : '-top'));
                await checkMarker(marker);
            }
            await page.locator('#btn-oc-next-hole').click({ trial: true });
            await page.locator('#btn-oc-more').click();
            await page.locator('#btn-oc-finish').click({ trial: true });
            await checkMarker(marker);
            await page.locator('#btn-oc-more').click();
            await page.locator('#btn-oc-fast-card').click();
            await expect(page.locator('body')).toHaveClass(/play-mode/);
            await shot(width + '-map');
            await checkMarker(marker);
            await page.locator('#btn-play-settings').click();
            await page.locator('#play-setting-fast-card').click();
            await expect(page.locator('body')).not.toHaveClass(/play-mode/);
            await checkMarker(marker);
        }
        await expect(toast).toBeHidden();
        await marker.tap();
        const details = page.locator('#add-round-form [role=status]').filter({ hasText: /Not saved/ });
        await expect(details).toHaveCount(count);
        await expect(details.first()).toContainText(name);
        await expect(details.first()).toBeInViewport();
        await shot('details');
        expect(await findDocs('whs_rounds', 'uid', uid)).toHaveLength(0);
    });
}
