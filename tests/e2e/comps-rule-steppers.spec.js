import { test, expect } from '@playwright/test';
import { seedPreapprovedEmail, throwawayEmail, registerAndVerifySignup,
    findDocs, writeDocFields } from './helpers/emulator.js';

test('every rule stepper of a two-rule competition is on screen and can be tapped', async ({ page }, info) => {
    const email = throwawayEmail('comps-steppers');
    await seedPreapprovedEmail(email);
    await page.goto('/');
    await page.locator('#btn-register').click();
    await page.locator('#auth-name').fill('Stepper Tester');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill('e2e-password-1');
    await registerAndVerifySignup(page, email);
    const [user] = await findDocs('users', 'email', email);
    const compId = `steppers-${user._id}`;
    await writeDocFields(`competitions/${compId}`, { name: 'Stepper Cup', visibility: 'public', ownerId: user._id,
        invitedUIDs: [], rules: [{ name: 'Pars', pts: 1 }, { name: 'Birdies', pts: 2 }],
        startingPoints: {}, createdAt: new Date() });
    await page.locator('.tab-btn[data-target="tab-comp"]').click();
    await expect(page.locator(`#comp-select option[value="${compId}"]`)).toBeAttached();
    await page.locator('#comp-select').selectOption(compId);

    const form = page.locator('#comp-dynamic-inputs');
    await expect(form.locator('.dynamic-rule-input')).toHaveCount(2);
    // Centred, so the fixed tab bar at the bottom is never what covers a button.
    await form.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await form.screenshot({ path: info.outputPath('steppers.png') });
    const width = page.viewportSize().width;
    for (const [i, rule] of ['Pars', 'Birdies'].entries()) {
        const input = form.locator('.dynamic-rule-input').nth(i);
        const [plus, minus] = [form.locator('.stepper-plus').nth(i), form.locator('.stepper-minus').nth(i)];
        // The middle of each button must belong to that button, inside the screen.
        for (const [name, button] of [['plus', plus], ['minus', minus]]) {
            const hit = await button.evaluate(el => {
                const box = el.getBoundingClientRect();
                return { right: box.right, own: document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === el };
            });
            expect.soft(hit.right, `${rule} ${name} ends inside the screen`).toBeLessThanOrEqual(width);
            expect.soft(hit.own, `${rule} ${name} is not covered`).toBe(true);
        }
        // Room for a two-digit count between the buttons.
        expect.soft(await input.evaluate(el => {
            const style = getComputedStyle(el);
            return el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        }), `${rule} count has room to show`).toBeGreaterThanOrEqual(20);
    }
    // The desktop project has no touch screen, so it clicks.
    const press = info.project.use.hasTouch ? 'tap' : 'click';
    for (const [i, taps] of [2, 3].entries()) {
        for (let n = 0; n < taps; n++) await form.locator('.stepper-plus').nth(i)[press]({ timeout: 5_000 });
        await form.locator('.stepper-minus').nth(i)[press]({ timeout: 5_000 });
        await expect(form.locator('.dynamic-rule-input').nth(i)).toHaveValue(String(taps - 1));
    }
});
