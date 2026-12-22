// ==========================================================================
// fast-card-strip.spec.js — Fast card: the big distance never clips
// ==========================================================================
// Gemini review of PR #206: at 1.3rem the Fast card strip had room for ~5
// characters beside "Hole 19 · Par 4", ⚡ Fast and ⋯ on a 375 px phone, so
// `243m · ±12` showed as `243m…` and `≈ 243m` as `≈ 24…`. Fast card now
// drops the accuracy (and ≈ below 390 px) and the compact Fast switch covers
// up to 430 px. This pins the distance fully visible and ⋯ tappable at 375,
// 390 and 414 px with a real (mocked) GPS fix.

import { test, expect } from '@playwright/test';
import { seedPreapprovedEmail, throwawayEmail, registerAndVerifySignup } from './helpers/emulator.js';

const PASSWORD = 'e2e-password-1';
// Keperra West hole 19 (public/courses/keperra.json): the tee is ~243 m
// from the green centre.
const TEE_19 = { latitude: -27.4100423, longitude: 152.9521676, accuracy: 12 };

test.beforeEach(({ }, testInfo) => {
    test.skip(!['phone', 'iphone-se'].includes(testInfo.project.name), 'phone layouts only');
});

test('Fast card: a 3-digit distance is never clipped at 375–414 px and ⋯ stays tappable', async ({ page }, testInfo) => {
    await page.addInitScript(() => localStorage.setItem('fastCard', 'on'));
    await page.context().setGeolocation(TEE_19);
    const email = throwawayEmail('fastcard');
    await seedPreapprovedEmail(email);
    await page.goto('/');
    await page.locator('#btn-register').click();
    await page.locator('#auth-name').fill('Fast Card');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill(PASSWORD);
    await registerAndVerifySignup(page, email);

    await page.locator('.tab-btn[data-target="tab-oncourse"]').click();
    await page.locator('#btn-mode-simple').click();
    await page.locator('#btn-round-9').click();
    await page.locator('#oc-course-select').selectOption({ label: 'Keperra – West Course (9 holes)' });
    await page.locator('#btn-oc-start').click();
    await expect(page.locator('#oncourse-hub')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('body')).toHaveClass(/fast-card/);
    await expect(page.locator('body')).not.toHaveClass(/play-mode/);
    await expect(page.locator('#oc-hole-display')).toHaveText('Hole 19');

    // S10: warm-up needs a second good fix.
    const gps = page.locator('#oc-strip-gps');
    await expect(gps).toHaveText('GPS warming', { timeout: 10_000 });
    await page.context().setGeolocation({ ...TEE_19, latitude: TEE_19.latitude + 0.00001 });
    // textContent keeps ≈ (GPS assist snapped the fix) and the accuracy;
    // CSS hides both on a phone in Fast card.
    await expect(gps).toHaveText(/^(≈ )?\d{3}m · ±12$/, { timeout: 10_000 });
    await expect(gps.locator('.oc-strip-gps-acc')).toBeHidden();

    const snapped = (await gps.textContent()).startsWith('≈');
    for (const width of [375, 390, 414]) {
        await page.setViewportSize({ width, height: 800 });
        await page.evaluate(() => window.scrollTo(0, 0));
        await expect(page.locator('#btn-oc-fast-card [data-fast-card-state]')).toBeHidden();
        const fit = await gps.evaluate(el => ({
            visible: el.innerText.trim(), scroll: el.scrollWidth, client: el.clientWidth,
        }));
        // ≈ is kept from 390 px, where it fits; below that only the number.
        const shown = snapped && width >= 390 ? /^≈ \d{3}m$/ : /^\d{3}m$/;
        expect(fit.visible, `${width}px: distance shown`).toMatch(shown);
        expect(fit.scroll, `${width}px: distance not clipped`).toBeLessThanOrEqual(fit.client);

        const more = page.locator('#btn-oc-more');
        const mb = await more.boundingBox();
        const gb = await gps.boundingBox();
        expect(mb.x + mb.width, `${width}px: ⋯ on screen`).toBeLessThanOrEqual(width);
        expect(mb.width).toBeGreaterThanOrEqual(44);
        expect(gb.x + gb.width, `${width}px: distance clear of ⋯`).toBeLessThanOrEqual(mb.x);
        await page.locator('#oc-exit-bar').screenshot({ path: testInfo.outputPath(`fast-card-strip-${width}.png`) });
        await more.click();
        await expect(more).toHaveAttribute('aria-expanded', 'true');
        await more.click();
        await expect(more).toHaveAttribute('aria-expanded', 'false');
    }
});
