// node --test --test-concurrency=1 tests/a11y/audit.mjs
import { after, afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { browser, fixture, show } from './browser.mjs';

after(() => browser.close());

async function audit(page, state) {
    const { violations, incomplete } = await page.evaluate(async () => {
        const result = await axe.run(document, {
            runOnly: { type: 'tag', values: [
                'wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice',
            ] },
        });
        const summary = items => items.map(({ id, nodes }) => [id, nodes.length, nodes[0].target]);
        return { violations: summary(result.violations), incomplete: summary(result.incomplete) };
    });
    console.log(state, JSON.stringify({ violations, incomplete }));
    return violations;
}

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

        async function openGrid() {
            await show(page, 'tab-oncourse');
            await page.locator('#btn-oc-log-past-round').press('Enter');
            await page.locator('#course-select').selectOption('Synthetic|Nine');
            await page.locator('#hole-grid-container').scrollIntoViewIfNeeded();
        }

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

        it('exposes one main heading and landmark per screen with no axe violations', async () => {
            const failures = {};
            for (const tab of ['login', 'tab-whs', 'tab-settings', 'tab-practice', 'tab-insights', 'tab-oncourse']) {
                if (tab !== 'login') await show(page, tab);
                const issues = await audit(page, tab);
                if (await page.getByRole('heading', { level: 1 }).count() !== 1) issues.push('h1');
                if (await page.getByRole('main').count() !== 1) issues.push('main');
                if (issues.length) failures[tab] = issues;
            }
            assert.deepEqual(failures, {});
        });

        it('keeps setup keyboard focus above the fixed navigation through the past-round button', async () => {
            await show(page, 'tab-oncourse');
            await page.locator('#btn-mode-simple').focus();
            const covered = [];
            const order = [];
            for (let i = 0; i < 40; i++) {
                const stop = await page.evaluate(() => {
                    const el = document.activeElement;
                    const rect = el.getBoundingClientRect();
                    const nav = document.querySelector('.tabs-container').getBoundingClientRect();
                    return { id: el.id || el.tagName, visible: rect.top >= 0 && rect.bottom <= nav.top };
                });
                order.push(stop.id);
                if (!stop.visible) covered.push(stop.id);
                if (stop.id === 'btn-oc-log-past-round') break;
                await page.keyboard.press('Tab');
            }
            assert.equal(order.at(-1), 'btn-oc-log-past-round');
            assert.ok(order.includes('oc-course-select'));
            assert.deepEqual(covered, []);
        });

        it('announces both initial and changed round setup selections', async () => {
            await show(page, 'tab-oncourse');
            for (const pair of [['btn-mode-simple', 'btn-mode-detailed'], ['btn-round-9', 'btn-round-18']]) {
                const states = () => Promise.all(pair.map(id => page.locator('#' + id).getAttribute('aria-pressed')));
                assert.deepEqual(await states(), ['true', 'false']);
                await page.locator('#' + pair[1]).press('Space');
                assert.deepEqual(await states(), ['false', 'true']);
                await page.locator('#' + pair[0]).press('Enter');
                assert.deepEqual(await states(), ['true', 'false']);
            }
        });

        it('moves focus into past-round entry, isolates it and returns on Escape or Close', async () => {
            await show(page, 'tab-oncourse');
            const opener = page.locator('#btn-oc-log-past-round');
            const active = () => page.evaluate(() => document.activeElement.id);
            await opener.press('Enter');
            assert.equal(await active(), 'btn-close-log-round');
            await page.keyboard.press('Tab');
            assert.equal(await active(), 'course-select');
            await page.locator('#btn-logout').evaluate(button => button.focus());
            assert.equal(await active(), 'course-select');
            await page.keyboard.press('Shift+Tab');
            assert.equal(await active(), 'btn-close-log-round');
            await page.keyboard.press('Escape');
            await page.locator('#add-round-container').waitFor({ state: 'hidden' });
            assert.equal(await active(), 'btn-oc-log-past-round');
            await opener.press('Enter');
            await page.locator('#btn-close-log-round').press('Enter');
            assert.equal(await active(), 'btn-oc-log-past-round');
            await opener.press('Enter');
            await page.mouse.click(50, viewport.height - 10);
            assert.equal(await active(), 'btn-oc-log-past-round');
            assert.equal(await page.locator('#add-round-container').isVisible(), false);
        });

        it('names score inputs by physical hole and passes axe with the grid in view', async () => {
            await openGrid();
            const dialog = page.locator('#add-round-container');
            const issues = await audit(page, 'past-round');
            assert.deepEqual(issues, []);
            for (let n = 10; n <= 18; n++) {
                assert.equal(await dialog.getByRole('spinbutton', { name: new RegExp('Hole ' + n + ' strokes') }).count(), 1);
            }
        });

        it('fits nine touch-sized score inputs without horizontal scrolling', async () => {
            await openGrid();
            const sizes = await page.locator('.hole-score-input').evaluateAll(inputs =>
                inputs.map(el => [el.offsetWidth, el.offsetHeight]));
            assert.equal(sizes.length, 9);
            assert.ok(sizes.every(([w, h]) => w >= 44 && h >= 44), JSON.stringify(sizes));
            assert.ok(await page.locator('#add-round-container .modal-content')
                .evaluate(el => el.scrollWidth <= el.clientWidth));
        });
    });
}
