import { test, expect } from '@playwright/test';
import { seedPreapprovedEmail, throwawayEmail, registerAndVerifySignup,
    findDocs, writeDocFields } from './helpers/emulator.js';

test('the coach shot-pattern card fits a small phone and still fills a desktop row', async ({ page }, info) => {
    const email = throwawayEmail('coach-width');
    await seedPreapprovedEmail(email);
    await page.goto('/');
    await page.locator('#btn-register').click();
    await page.locator('#auth-name').fill('Width Coach');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill('e2e-password-1');
    await registerAndVerifySignup(page, email);
    const [coach] = await findDocs('users', 'email', email);
    const uid = `athlete-${coach._id}`;
    await writeDocFields(`users/${coach._id}`, { isCoach: true });
    await writeDocFields(`users/${uid}`, { uid, name: 'Width Athlete', displayName: 'Width Athlete',
        email: `athlete-${email}`, status: 'approved', coaches: [coach._id] });
    await writeDocFields(`shots/${uid}`, { uid, club: 'Driver', timestamp: new Date().toISOString(),
        startLine: 'Straight', trajectory: 'High', shape: 'Straight', missPattern: 'On Target' });

    await page.setViewportSize({ width: 375, height: 667 });
    await page.reload();
    await page.locator('#tab-btn-coach').click({ timeout: 20_000 });
    await page.locator('.coach-roster-card', { hasText: 'Width Athlete' }).locator('.athlete-view-btn').click();
    const panel = page.locator('#coach-shot-dispersion');
    const card = page.locator('#coach-player-view section', { has: panel });
    await panel.locator('.disp-group[data-group="driver"]').click({ timeout: 20_000 });
    await panel.locator('.disp-range[data-days="30"]').click();
    await expect(panel).toContainText('Trajectory (1 shot)');

    // The app hides sideways overflow, so anything past the edge is cut off. Compare with
    // the grid, not the screen: scrolling to a card that is too wide can shift the page.
    const measure = () => card.evaluate(el => {
        const right = node => { const r = document.createRange(); r.selectNodeContents(node); return r.getBoundingClientRect().right; };
        const box = el.getBoundingClientRect(), grid = el.parentElement.getBoundingClientRect();
        const percents = [...el.querySelectorAll('span, div')].filter(n => !n.children.length && /^\d+%$/.test(n.textContent.trim()));
        return { left: box.left, right: box.right, width: box.width, gridLeft: grid.left, gridRight: grid.right,
            percents: percents.length, lastPercent: Math.max(...percents.map(right)), screen: innerWidth };
    });
    const seen = {};
    for (const [name, width, height] of [['small', 320, 568], ['phone', 375, 667], ['desktop', 1280, 900]]) {
        await page.setViewportSize({ width, height });
        await card.evaluate(el => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
        await page.screenshot({ path: info.outputPath(`${name}.png`) });
        seen[name] = await measure();
    }
    await info.attach('widths', { body: JSON.stringify(seen), contentType: 'application/json' });
    const { small, phone, desktop } = seen;
    for (const view of [small, phone]) {
        expect(view.percents).toBe(20);
        expect.soft(view.gridRight, `the grid fits ${view.screen}px`).toBeLessThanOrEqual(view.screen);
        expect.soft(view.lastPercent, `every percent sign fits ${view.screen}px`).toBeLessThanOrEqual(view.gridRight);
        expect.soft(view.right, `the card fits ${view.screen}px`).toBeLessThanOrEqual(view.gridRight + 1);
        expect.soft(view.width, 'the card uses the full phone width').toBeGreaterThan(view.screen - 20);
    }
    expect.soft(Math.abs(desktop.left - desktop.gridLeft), 'the desktop card starts at the left column').toBeLessThan(2);
    expect.soft(Math.abs(desktop.right - desktop.gridRight), 'the desktop card ends at the right column').toBeLessThan(2);
});
