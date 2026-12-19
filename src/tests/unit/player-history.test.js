import { afterEach, expect, it, vi } from 'vitest';
import { getDoc } from 'firebase/firestore';
import { fetchIndexHistory } from '../../whs.js';
import { getActiveStrategy, STRATEGIES } from '../../strategy.js';

vi.mock('../../firebase-config.js', () => ({ db: {}, auth: { currentUser: { uid: 'me' } } }));
vi.mock('firebase/firestore', () => ({
    doc: (_, ...parts) => parts.join('/'), getDoc: vi.fn(),
}));
vi.mock('../../ui.js', () => ({ UI: {} }));
vi.mock('../../modules/insights-render.js', () => ({ renderIndexExplainer: vi.fn() }));

const older = { index: '10.1', date: '2026-10-01' };
const newer = { index: '9.2', date: '2026-11-01' };
const offline = new Error('offline');

function historySources(stored, legacy) {
    getDoc.mockImplementation(async path => {
        const entries = {
            'users/player/private/handicap': stored,
            'profiles/player': legacy,
        }[path];
        if (entries instanceof Error) throw entries;
        return { exists: () => entries != null, data: () => ({ indexHistory: entries }) };
    });
}

afterEach(() => {
    vi.useRealTimers();
    vi.resetAllMocks();
});

it('merges overlapping private and legacy histories once, in date order', async () => {
    historySources([newer], [older, { ...newer }]);
    expect(await fetchIndexHistory('player')).toEqual([older, newer]);
});

it.each([
    ['both documents absent', null, null, []],
    ['profile unavailable', [newer], offline, [newer]],
    ['private read unavailable', offline, [older], [older]],
    ['private read unavailable and no legacy history', offline, null, null],
    ['no private history and profile unavailable', null, offline, null],
])('distinguishes missing and unreadable index history with %s', async (_, stored, legacy, expected) => {
    historySources(stored, legacy);
    expect(await fetchIndexHistory('player')).toEqual(expected);
});

it('selects the latest active strategy on inclusive local days and resolves legacy names', async () => {
    vi.useFakeTimers();
    getDoc.mockResolvedValue({ exists: () => true, data: () => ({ strategyPeriods: [
        { name: 'Home course', start: '2026-09-01', end: '2026-09-03' },
        { name: 'decade', start: '2026-09-02', end: '2026-09-02' },
        { name: 'Custom', start: '2026-10-01', end: null },
    ] }) });
    vi.setSystemTime(new Date(2026, 8, 2, 6));
    expect(await getActiveStrategy()).toEqual({ name: 'decade', ...STRATEGIES['DECADE (Fawcett)'] });
    vi.setSystemTime(new Date(2026, 8, 3, 6));
    expect(await getActiveStrategy()).toEqual({ name: 'Home course', hint: null, par5: null });
    vi.setSystemTime(new Date(2026, 8, 4, 6));
    expect(await getActiveStrategy()).toBeNull();
    expect(getDoc).toHaveBeenCalledExactlyOnceWith('users/me');
});
