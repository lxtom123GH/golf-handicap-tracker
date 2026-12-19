// node --test --test-concurrency=1 tests/a11y/audit.mjs
import { after, afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { browser, fixture, show } from './browser.mjs';

after(() => browser.close());

for (const viewport of [{ width: 375, height: 667 }, { width: 1280, height: 720 }]) {
    describe(`${viewport.width} × ${viewport.height}`, () => {
        let page;
        beforeEach(async () => {
            page = await fixture(viewport);
            page.setDefaultTimeout(5000);
        });
        afterEach(async () => {
            const errors = await page.pageErrors();
            await page.close();
            assert.deepEqual(errors, []);
        });

        it('keeps sign-in controls in keyboard order with a visible outline', async () => {
            const stops = [];
            for (const id of ['auth-email', 'auth-password', 'btn-login', 'btn-register',
                'link-forgot-password', 'btn-google-signin']) {
                await page.keyboard.press('Tab');
                const [active, style] = await page.evaluate(() =>
                    [document.activeElement.id, getComputedStyle(document.activeElement).outlineStyle]);
                assert.equal(active, id);
                if (style === 'none') stops.push(id);
            }
            assert.deepEqual(stops, []);
        });

        it('provides touch-sized account form links', async () => {
            await page.locator('#auth-switch-back').evaluate(el => el.classList.remove('hidden'));
            for (const id of ['link-forgot-password', 'link-back-login']) {
                const link = await page.locator('#' + id).boundingBox();
                assert.ok(link.height >= 44, `${id} height ${link.height}`);
            }
        });

        it('respects reduced motion in styles and leaves the form usable', async () => {
            await show(page, 'tab-oncourse');
            const motion = await page.evaluate(() => ({
                scroll: getComputedStyle(document.documentElement).scrollBehavior,
                fade: getComputedStyle(document.getElementById('tab-oncourse')).animationDuration,
                transition: getComputedStyle(document.getElementById('oc-course-select')).transitionDuration,
            }));
            assert.equal(motion.scroll, 'auto');
            assert.ok(parseFloat(motion.fade) < 0.001 && parseFloat(motion.transition) < 0.001);
            await page.locator('#oc-course-select').focus();
            assert.equal(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'solid');
        });
    });
}
