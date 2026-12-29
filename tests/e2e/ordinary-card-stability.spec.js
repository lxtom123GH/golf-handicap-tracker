import { test, expect } from '@playwright/test';
import { startWithPastRound } from './helpers/card-notices.js';

test.use({ hasTouch: true, serviceWorkers: 'block', viewport: { width: 375, height: 667 } });

// Sample every frame. Checking only after mouseup misses a jump that reverses.
async function watch(page) {
    await page.evaluate(() => {
        const positions = () => [...document.querySelectorAll('#oc-group-scores button')].flatMap(el => {
            const { x, y } = el.getBoundingClientRect();
            return [x, y];
        });
        const start = positions();
        let moved = 0, id;
        function step() {
            const now = positions();
            moved = Math.max(moved, ...start.map((v, i) => Math.abs(v - now[i])));
            id = requestAnimationFrame(step);
        }
        step();
        window.stopWatching = () => { cancelAnimationFrame(id); return moved; };
    });
}

for (const [width, height] of [[375, 667], [390, 844], [812, 375]]) {
    for (const refused of [false, true]) for (const delta of [1, -1]) {
        test(`ordinary card ${width}x${height} ${refused ? 'refusal' : 'save'} ${delta}`, async ({ page, context }, info) => {
            await startWithPastRound(page, { refused });
            await page.setViewportSize({ width, height });
            const player = delta === 1 ? 0 : 1;
            const plus = page.locator('#oc-group-scores .btn-grid-plus').nth(player);
            const button = delta === 1 ? plus : page.locator('#oc-group-scores .btn-grid-minus').nth(player);
            const scores = () => page.locator('#oc-group-scores .oc-score-value').evaluateAll(els => els.map(el => +el.textContent));
            const marker = page.getByRole('button', { name: '1 past round not saved' });
            const toast = page.locator('#round-save-toast');
            const banner = page.locator('#offline-banner');
            await button.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
            await expect(button).toBeInViewport({ ratio: 1 });

            async function press(label, target, change) {
                const initial = await scores();
                const { x, y, width, height } = await target.boundingBox();
                const point = [x + width / 2, y + height / 2];
                const hit = () => target.evaluate((el, xy) => document.elementFromPoint(...xy) === el, point);
                expect(await hit()).toBe(true);
                await watch(page);
                if (change) {
                    await page.mouse.move(...point);
                    await page.mouse.down();
                    await change();
                    await page.screenshot({ path: info.outputPath(label + '.png'), scale: 'css' });
                    expect.soft(await hit(), label).toBe(true);
                    await page.mouse.up();
                } else {
                    for (let i = 0; i < 10; i++) {
                        if (i === 3 || i === 7) await context.setOffline(i === 3);
                        await page.touchscreen.tap(...point);
                    }
                }
                const actual = await scores();
                const moved = await page.evaluate(() => window.stopWatching());
                console.log(JSON.stringify({ label, moved, player, initial, actual }));
                expect.soft(moved, label).toBe(0);
                expect.soft(actual, label).toEqual(initial.map((n, i) => n + (i === player ? (change ? delta : 10) : 0)));
            }

            // Give the guest enough strokes for the held minus presses.
            if (delta < 0) for (let i = 0; i < 5; i++) await plus.click();
            await expect(banner).toBeVisible();
            await press(refused ? 'refusal' : 'save', button, async () => {
                await context.setOffline(false);
                await expect(refused ? marker : toast).toBeVisible({ timeout: 30000 });
                if (!refused) await expect(toast).toContainText('Round saved');
            });
            await press('rapid', plus);
            if (!refused) {
                await press('fade', button, () => expect(toast).toBeHidden());
                return;
            }
            for (const offline of [true, false]) {
                await press(offline ? 'drop' : 'return', button, async () => {
                    await context.setOffline(offline);
                    await expect(banner).toBeVisible({ visible: offline });
                    await expect(marker).toBeInViewport({ ratio: 1 });
                });
            }
            await press('dismiss', button, async () => {
                // Trigger the real discard handler without putting a modal over the held pointer.
                await page.locator('#add-round-form button').filter({ hasText: /Discard this card/ }).evaluate(el => el.click());
                await expect(marker).toBeHidden();
            });
        });
    }
}
