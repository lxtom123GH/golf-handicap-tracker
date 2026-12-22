import { expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { AppState } from '../../src/state.js';

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: {}, functions: {} }));

it('keeps a route from Strategy management back to the same live round', async () => {
    const html = new DOMParser().parseFromString(readFileSync('index.html', 'utf8'), 'text/html');
    document.body.append(html.getElementById('main-app'));
    const byId = id => document.getElementById(id);
    byId('main-app').classList.remove('hidden');
    byId('strategy-banner').classList.remove('hidden');
    byId('strategy-section').scrollIntoView = vi.fn();
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const style = document.createElement('style');
    style.textContent = readFileSync('src/style.css', 'utf8');
    document.head.append(style);
    const nav = document.querySelector('.tabs-container');
    // jsdom does not resolve competing important rules by specificity.
    const hides = [...style.sheet.cssRules].filter(rule => rule.style?.display === 'none'
        && rule.selectorText.includes('.tabs-container'));
    const checkTab = tab => {
        expect(document.body.dataset.activeTab).toBe(tab);
        expect(nav.classList.contains('hidden')).toBe(false);
        expect(hides.some(rule => nav.matches(rule.selectorText)), tab).toBe(tab === 'tab-oncourse');
    };

    Object.assign(AppState, { activeRoundId: 'r1', currentUser: { uid: 'me' }, currentHole: 8,
        currentRoundCourseName: 'Custom Course', currentRoundTee: 'White', currentRoundHoles: 9,
        liveRoundGroups: [{ uid: 'me', scores: { 8: 4 } }] });
    document.body.classList.add('round-active');
    (await import('../../src/ui.js')).initNavigation();
    (await import('../../src/modules/quick-start.js')).initQuickStart();
    (await import('../../src/oncourse.js')).bindHoleNav();
    (await import('../../src/strategy.js')).initStrategy();

    checkTab('tab-oncourse');
    byId('btn-oc-more').click();
    byId('btn-oc-home').click();
    checkTab('tab-whs');
    byId('btn-strategy-banner-manage').click();
    checkTab('tab-insights');
    nav.querySelector('[data-target="tab-whs"]').click();
    checkTab('tab-whs');
    expect(byId('btn-home-play').textContent).toBe('Resume round');
    byId('btn-home-play').click();
    checkTab('tab-oncourse');
    expect(AppState.activeRoundId).toBe('r1');
    expect(AppState.liveRoundGroups[0].scores).toEqual({ 8: 4 });
});
