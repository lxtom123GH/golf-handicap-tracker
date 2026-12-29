import AxeBuilder from '@axe-core/playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Largest CLS session window, with gaps <1s and total duration <5s.
function watchLayout() {
    let first = -Infinity, last = -Infinity, sum = 0;
    window.climbCLS = 0;
    new PerformanceObserver(list => {
        for (const shift of list.getEntries()) {
            if (shift.hadRecentInput) continue;
            if (shift.startTime - last >= 1000 || shift.startTime - first >= 5000) {
                first = shift.startTime;
                sum = 0;
            }
            last = shift.startTime;
            sum += shift.value;
            window.climbCLS = Math.max(window.climbCLS, sum);
        }
    }).observe({ type: 'layout-shift', buffered: true });
}

function measureGeometry() {
    const targets = [];
    const selector = 'button, input:not([type=hidden]), select, textarea, a[href], summary, [role=button], [tabindex="0"]';
    for (const el of document.querySelectorAll(selector)) {
        if (el.matches(':disabled') || el.closest('[inert]') || !el.checkVisibility({ visibilityProperty: true })) continue;
        const rect = el.getBoundingClientRect();
        if (!rect.width || !rect.height || (rect.width >= 44 && rect.height >= 44)) continue;
        if (Array.from(el.labels || []).some(label => {
            const r = label.getBoundingClientRect();
            return r.width >= 44 && r.height >= 44 && label.checkVisibility();
        })) continue;
        targets.push({ element: el.id || el.className || el.tagName.toLowerCase(),
            width: Math.round(rect.width * 10) / 10, height: Math.round(rect.height * 10) / 10 });
    }
    const overflow = document.documentElement.scrollWidth > document.documentElement.clientWidth;
    return { targets, overflow, cls: window.climbCLS };
}

export async function measure(page, info, journey) {
    const dir = resolve(info.outputPath('measurements'));
    mkdirSync(dir, { recursive: true });
    const steps = [], screens = [], errors = new Set();
    let cls = 0;
    // Count distinct diagnostics over the journey. Never persist message text or URLs.
    page.on('pageerror', e => errors.add('page:' + e.message));
    page.on('console', msg => { if (msg.type() === 'error') errors.add('console:' + msg.text()); });
    await page.addInitScript(watchLayout);
    return {
        async step(name, action) {
            try {
                await action();
                steps.push({ name, pass: true });
            } catch (error) {
                steps.push({ name, pass: false });
                throw error;
            }
        },
        async screen(name) {
            await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
            const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
            const geometry = await page.evaluate(measureGeometry);
            cls = Math.max(cls, geometry.cls);
            const rules = result.violations.map(rule => ({ id: rule.id, impact: rule.impact,
                targets: rule.nodes.map(node => node.target) }));
            screens.push({ name, ...geometry, rules, incomplete: result.incomplete.map(rule => rule.id) });
            const shot = await page.screenshot({ type: 'jpeg', quality: 70, animations: 'disabled', scale: 'css' });
            if (shot.length >= 300000) throw new Error('Capture exceeds 300 KB');
            writeFileSync(resolve(dir, name + '.jpg'), shot);
        },
        async finish() {
            cls = Math.max(cls, await page.evaluate(() => window.climbCLS || 0).catch(() => 0));
            const rules = screens.flatMap(s => s.rules);
            const metrics = {
                axe: rules.reduce((n, r) => n + r.targets.length * (['serious', 'critical'].includes(r.impact) ? 3 : 1), 0),
                contrast: rules.filter(r => r.id === 'color-contrast').reduce((n, r) => n + r.targets.length, 0),
                targets: screens.reduce((n, s) => n + s.targets.length, 0),
                overflow390: screens.filter(s => s.overflow && page.viewportSize().width === 390).length,
                errors: errors.size, cls: Number(cls > 0.1), deadEnds: steps.filter(s => !s.pass).length,
            };
            writeFileSync(resolve(dir, 'score.json'), JSON.stringify({ project: info.project.name, journey, steps,
                metrics, total: Object.values(metrics).reduce((a, b) => a + b), cls, screens }, null, 2));
        },
    };
}
