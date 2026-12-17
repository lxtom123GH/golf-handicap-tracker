import { expect, it, vi } from 'vitest';
import { bindCoachDashboard } from '../../src/coach.js';
import { getDocs } from 'firebase/firestore';
import { mountHolePlanCard } from '../../src/modules/hole-plan-card.js';

vi.mock('../../src/firebase-config.js', () => ({ db: {}, functions: {} }));
vi.mock('firebase/firestore', () => ({
    collection: (_db, name) => name, query: (...args) => args,
    where: (_field, _op, value) => value, orderBy: vi.fn(), limit: vi.fn(),
    getDocs: vi.fn(), getDoc: async () => ({ exists: () => false }), doc: vi.fn(),
}));
vi.mock('../../src/ai.js', () => ({ generateAIResponse: vi.fn() }));
vi.mock('../../src/state.js', () => ({ AppState: { currentUser: { uid: 'coach' } } }));
vi.mock('../../src/analytics.js', () => ({ aggregateShotPatterns: vi.fn() }));
vi.mock('../../src/videos.js', () => ({ renderVideoLibrary: vi.fn() }));
vi.mock('../../src/modules/hole-plan-card.js', () => ({
    mountHolePlanCard: vi.fn((root, { targetUid }) => { root.textContent = targetUid; }),
}));

it('removes the old editor immediately and ignores a late rounds read after switching players', async () => {
    document.body.innerHTML = `
        <section><div id="coach-roster-list"></div></section>
        <div id="coach-player-view">
            <button id="btn-coach-back"></button><div id="coach-view-name"></div>
            <div id="coach-plan-name"></div><div id="coach-plan-root"></div>
            <div id="coach-view-hi"></div><div id="coach-stat-putts"></div>
            <div id="coach-stat-fwy"></div><div id="coach-stat-gir"></div>
            <table><tbody id="coach-whs-tbody"></tbody></table>
        </div>`;
    const athletes = ['A', 'B'].map(id => ({ id, data: () => ({ displayName: id }) }));
    let hold = false;
    let finishFirstRead;
    getDocs.mockImplementation(async ([name, uid]) => {
        if (name === 'users') return athletes;
        if (name !== 'whs_rounds') return [];
        const rows = [{ id: uid, data: () => ({ course: uid, adjustedGross: 80, rating: 72, slope: 113 }) }];
        if (hold && uid === 'A') {
            return new Promise(resolve => { finishFirstRead = () => resolve(rows); });
        }
        return rows;
    });
    window.currentUserIsCoach = true;
    bindCoachDashboard();
    await vi.waitFor(() => expect(document.querySelectorAll('.athlete-view-btn')).toHaveLength(2));
    const open = i => document.querySelectorAll('.athlete-view-btn')[i].click();
    const back = () => document.getElementById('btn-coach-back').click();
    const editor = () => document.getElementById('coach-plan-root').textContent;
    open(0);
    await vi.waitFor(() => expect(editor()).toBe('A'));

    back();
    hold = true;
    open(0);
    await vi.waitFor(() => expect(finishFirstRead).toBeTypeOf('function'));
    back();
    open(1);
    expect.soft(editor()).toBe('');
    await vi.waitFor(() => expect(editor()).toBe('B'));
    const mounts = mountHolePlanCard.mock.calls.length;
    finishFirstRead();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect.soft(mountHolePlanCard).toHaveBeenCalledTimes(mounts);
    expect.soft(editor()).toBe('B');
    expect(document.querySelector('#coach-whs-tbody td:nth-child(2)').textContent).toBe('B');
});
