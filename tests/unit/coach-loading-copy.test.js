import { describe, it, expect, vi } from 'vitest';
const { getDoc, getDocs, query, collection, limit } = vi.hoisted(() => ({ getDoc: vi.fn(), getDocs: vi.fn(), query: vi.fn((...args) => args), collection: vi.fn((db, name) => name), limit: vi.fn(n => ({ limit: n })) }));
vi.mock('../../src/firebase-config.js', () => ({ db:{}, functions:{} }));
vi.mock('firebase/firestore', () => ({ getDoc, collection,query,where:vi.fn(),getDocs,doc:vi.fn(),updateDoc:vi.fn(),addDoc:vi.fn(),serverTimestamp:vi.fn(),orderBy:vi.fn(),limit,arrayUnion:vi.fn(),arrayRemove:vi.fn() }));
vi.mock('firebase/functions', () => ({ httpsCallable:vi.fn() }));
vi.mock('../../src/ui.js', () => ({ UI:{} }));
vi.mock('../../src/state.js', () => ({ AppState:{currentUser:{uid:'synthetic-player'}} }));
vi.mock('../../src/ai.js', () => ({ generateAIResponse:vi.fn() }));
vi.mock('../../src/analytics.js', () => ({ aggregateShotPatterns:vi.fn() }));
vi.mock('../../src/modules/hole-plan-card.js', () => ({ mountHolePlanCard:vi.fn() }));
vi.mock('../../src/modules/intent-render.js', () => ({ renderIntentPanel:vi.fn() }));
vi.mock('../../src/videos.js', () => ({ renderVideoLibrary: vi.fn() }));
import { bindCoachTools, bindCoachDashboard } from '../../src/coach.js';

describe('coach roster differential trend', () => {
    const level = count => Array(count).fill(82);
    it.each([
        ...[4, 5, 6, 7, 8, 9, 10].map(n => [level(n), 'Stable']),
        [[78, 78, 84, 84, 84], 'Improving'],
        [[84, 84, 78, 78, 78], 'Declining'],
        [[82, 82, 82, 82, 88], 'Improving'],
    ])('classifies scores %j as %s', async (scores, expected) => {
        document.body.innerHTML = '<div id="coach-roster-list"></div>';
        getDoc.mockResolvedValue({ exists: () => false });
        const athlete = { id: 'trend-player', data: () => ({ displayName: 'Athlete' }) };
        const rounds = scores.map((adjustedGross, i) => ({
            id: String(i), data: () => ({ rating: 72, slope: 113, adjustedGross, holesPlayed: 18 }),
        }));
        getDocs.mockImplementation(async ([name]) => name === 'users' ? [athlete] : rounds);
        window.currentUserIsCoach = true;
        bindCoachDashboard();
        await vi.waitFor(() => expect(document.querySelector('.coach-roster-card')).not.toBeNull());
        expect(document.querySelector('.coach-roster-card .status-badge').textContent).toContain(expected);
    });
});

describe('coach list state copy', () => {
    it('replaces loading with a safe recovery message after a read fails', async () => {
        document.body.innerHTML='<button id="btn-manage-coaches">Manage</button><div id="manage-coaches-container"><ul id="my-coaches-list"></ul></div>';
        getDoc.mockRejectedValueOnce(new Error('SENSITIVE_DIAGNOSTIC'));
        bindCoachTools();
        document.getElementById('btn-manage-coaches').click();
        const list=document.getElementById('my-coaches-list');
        await vi.waitFor(() => expect(list.textContent).toMatch(/Could not load/));
        expect(list.textContent).toMatch(/reopen|try again/);
        expect(list.textContent).not.toMatch(/Loading|SENSITIVE_DIAGNOSTIC/);
    });
});

it('shows which side of a drill comparison has no recorded observations', async () => {
    document.body.innerHTML = '<div id="coach-roster-list"></div><div id="coach-view-name"></div><div id="coach-drill-impact"></div>';
    const timestamp = day => ({ toDate: () => new Date(2026, 0, day) });
    const snap = data => {
        const docs = data.map((value, i) => ({ id: String(i), data: () => value }));
        return { docs, empty: !docs.length, forEach: fn => docs.forEach(fn) };
    };
    const rounds = [1, 2, 4, 5].map(day => ({
        date: timestamp(day), stats: { putts: 30, gir: day < 3 ? null : 0, fwy: null },
    }));
    collection.mockImplementation((_db, ...path) => path.join('/'));
    getDoc.mockResolvedValue({ exists: () => false });
    getDocs.mockImplementation(async ([path]) => {
        if (path === 'users') return snap([{ displayName: 'Player' }]);
        if (path.endsWith('/assignedDrills')) return snap([{ completed: true, completedAt: timestamp(3) }]);
        return snap(path === 'whs_rounds' ? rounds : []);
    });
    window.currentUserIsCoach = true;
    bindCoachDashboard();
    await vi.waitFor(() => expect(document.querySelector('.athlete-view-btn')).not.toBeNull());
    document.querySelector('.athlete-view-btn').click();
    const panel = document.getElementById('coach-drill-impact');
    await vi.waitFor(() => expect(panel.textContent).toContain('Putts/18'));
    expect(panel.textContent).toMatch(/GIR\/18: Not recorded → 0/);
    expect(panel.textContent).toMatch(/FIR\/18: Not recorded/);
});

// PR #17 review, 13 Oct, P3 (issuecomment-6146051522).
it('bounds practice history independently of the complete WHS pairing record', async () => {
    document.body.innerHTML = '<div id="coach-roster-list"></div><div id="coach-view-name"></div>';
    getDoc.mockResolvedValue({ exists: () => false });
    const empty = { forEach: () => {} };
    getDocs.mockImplementation(async args => args[0] === 'users'
        ? { forEach: fn => fn({ id: 'athlete', data: () => ({ displayName: 'Test Athlete' }) }) } : empty);
    query.mockClear();
    window.currentUserIsCoach = true;
    bindCoachDashboard();
    await vi.waitFor(() => expect(document.querySelector('.athlete-view-btn')).not.toBeNull());
    document.querySelector('.athlete-view-btn').click();
    await vi.waitFor(() => expect(query.mock.calls.some(args => args[0] === 'practice_rounds')).toBe(true));
    const practiceQuery = query.mock.calls.find(args => args[0] === 'practice_rounds');
    expect(practiceQuery).toContainEqual({ limit: 10 });
    expect(query.mock.calls.filter(args => args[0] === 'whs_rounds').every(args => !args.some(arg => arg?.limit))).toBe(true);
});
