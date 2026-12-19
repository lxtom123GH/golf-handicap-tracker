import { afterEach, expect, it, vi } from 'vitest';
import { getDocs, where } from 'firebase/firestore';
import { AppState } from '../../state.js';
import { initInsights, renderCategoryInsights } from '../../modules/insights-render.js';

vi.mock('../../firebase-config.js', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
    collection: vi.fn(), where: vi.fn(), orderBy: vi.fn(), limit: vi.fn(), query: vi.fn(), getDocs: vi.fn(),
}));

afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
});

it('switches from progress to category comparisons only after three eligible rounds', () => {
    document.body.innerHTML = '<div id="performance-insights"></div>';
    const panel = document.querySelector('#performance-insights');
    const nine = { holesPlayed: 9, stats: { putts: 17, gir: 2, fwy: 4 } };
    AppState.currentRounds = [nine, nine, { ...nine, notCounting: true }];
    renderCategoryInsights();
    expect(panel.textContent).toContain('2 of 3');
    AppState.currentRounds = [...AppState.currentRounds, nine];
    renderCategoryInsights();
    expect(panel.querySelector('.cold-start-preview')).toBeNull();
    expect(panel.textContent).toContain('you 34');
    expect(panel.textContent).toContain('Biggest opportunity');
});

it('can retry a failed read and switch clubs in the intent panel below the tendency threshold', async () => {
    document.body.innerHTML = `
        <button id="btn-load-club-insights"></button>
        <div id="club-insights"></div><div id="intent-card"></div>`;
    AppState.viewingPlayerId = 'student';
    AppState.currentUser = { uid: 'coach' };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
        setTransform: vi.fn(), clearRect: vi.fn(), fillRect: vi.fn(), fillText: vi.fn(),
        beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), arc: vi.fn(), fill: vi.fn(),
    });
    const shot = club => ({ data: () => ({
        club, lineIntended: [[0, 0], [0, 120]], lineActual: [[0, 0], [5, 110]],
    }) });
    getDocs.mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValueOnce([shot('Driver'), shot('7 Iron'), shot('Driver')]);
    initInsights();
    const button = document.querySelector('button');
    const clubs = document.querySelector('#club-insights');
    const panel = document.querySelector('#intent-card');
    button.click();
    expect(button.disabled).toBe(true);
    await vi.waitFor(() => expect(button.disabled).toBe(false));
    expect(clubs.textContent).toContain('Could not load');
    button.click();
    await vi.waitFor(() => expect(button.disabled).toBe(false));
    expect(where).toHaveBeenLastCalledWith('uid', '==', 'student');
    expect(clubs.textContent).toContain('Not enough detailed shots');
    expect(panel.textContent).toContain('1 of 5 shots logged for 7 Iron');
    const select = panel.querySelector('select');
    select.value = 'Driver';
    select.dispatchEvent(new Event('change'));
    expect(panel.textContent).toContain('2 of 5 shots logged for Driver');
    expect(panel.textContent).not.toContain('1 of 5');
    expect(getDocs).toHaveBeenCalledTimes(2);
});
