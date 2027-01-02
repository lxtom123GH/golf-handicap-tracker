import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { AppState } from '../../state.js';
import { mountHoleOverlay } from '../../hole-overlay.js';
import { mountHolePlanCard, PLAN_MAX_POINTS } from '../../modules/hole-plan-card.js';
import { refreshWizardFlow, saveShotPlan } from '../../modules/score-input.js';
import { nextShotNumber } from '../../round-shot-number.js';

vi.mock('../../firebase-config.js', () => ({ db: {} }));
vi.mock('../../ui.js', () => ({ UI: {} }));
vi.mock('../../oncourse.js', () => ({}));
vi.mock('../../modules/card-render.js', () => ({}));
vi.mock('../../hole-overlay.js', () => ({
    loadCourseOverlay: async () => ({ holes: { 10: {}, 11: {} } }),
    mountHoleOverlay: vi.fn(),
}));
vi.mock('firebase/firestore', () => ({
    collection: (_, path) => path,
    doc: (base, ...path) => base === 'shots' ? { id: 'new-shot' } : path.join('/'),
    getDoc: vi.fn(), setDoc: vi.fn(), updateDoc: vi.fn(),
}));

const find = selector => document.querySelector(selector);
const line = [{ x: 0, y: 0 }, { x: 3, y: 120 }];

beforeEach(() => {
    AppState.currentUser = { uid: 'me' };
    AppState.currentHole = 2;
    AppState.currentHoleShots = [];
    AppState.currentShotData = { hole: 2, shotNumber: 1, lineIntended: line };
    document.body.innerHTML = `
        <div id="oncourse-wizard" class="map-first draw-mode">
            <button id="btn-save-plan"></button><button id="btn-save-shot-final"></button>
        </div>
        <button id="btn-oc-track-shot"></button>`;
});

afterEach(() => {
    vi.useRealTimers();
    vi.resetAllMocks();
    document.body.replaceChildren();
});

it('keeps an incomplete line open for editing without creating a shot', () => {
    vi.useFakeTimers();
    AppState.currentShotData = { ...AppState.currentShotData, lineIntended: line.slice(0, 1) };
    refreshWizardFlow();
    expect(find('#btn-save-plan').classList.contains('hidden')).toBe(true);
    saveShotPlan();
    expect(find('#oncourse-wizard').classList.contains('hidden')).toBe(false);
    expect(AppState.currentHoleShots).toEqual([]);
    expect(setDoc).not.toHaveBeenCalled();
});

it('creates and revises one plan locally while offline without advancing the stroke', () => {
    vi.useFakeTimers();
    setDoc.mockReturnValue(new Promise(() => {}));
    updateDoc.mockReturnValue(new Promise(() => {}));
    refreshWizardFlow();
    expect(find('#oncourse-wizard').classList.contains('plan-offered')).toBe(true);
    const previous = AppState.currentHoleShots;
    saveShotPlan();
    expect(previous).toEqual([]);
    expect(find('#oncourse-wizard').classList.contains('hidden')).toBe(true);
    expect(find('#oncourse-wizard').classList.contains('map-first')).toBe(false);
    expect(find('#btn-oc-track-shot').textContent).toContain('Log shot 1');
    const plan = { uid: 'me', hole: 2, shotNumber: 1, planned: true, lineIntended: line };
    expect(setDoc).toHaveBeenCalledExactlyOnceWith({ id: 'new-shot' }, plan);

    AppState.currentShotData = { ...AppState.currentHoleShots[0], club: '7 Iron' };
    saveShotPlan();
    expect(updateDoc).toHaveBeenCalledExactlyOnceWith('shots/new-shot', expect.objectContaining({ club: '7 Iron' }));
    expect(AppState.currentHoleShots).toEqual([{ ...plan, id: 'new-shot', club: '7 Iron' }]);
    expect(nextShotNumber()).toBe(1);
});

it('prefills a coach plan, enforces the point cap and writes a replacement in the physical hole frame', async () => {
    const root = document.createElement('div');
    document.body.append(root);
    const setPlan = vi.fn();
    let intended = null;
    mountHoleOverlay.mockReturnValue({
        frame: { origin: [-27, 153], bearing: 45 },
        setPlan, setCurves: vi.fn(), getCurves: () => ({ intended }),
    });
    getDoc.mockResolvedValue({ exists: () => true, data: () => ({ line, note: 'Old line' }) });
    setDoc.mockResolvedValue();
    mountHolePlanCard(root, { authorRole: 'coach', targetUid: 'student' });
    await vi.waitFor(() => expect(setPlan).toHaveBeenCalledWith([[0, 0], [3, 120]]));
    expect(find('.plan-note').value).toBe('Old line');
    const { onChange } = mountHoleOverlay.mock.calls[0][2];
    const save = find('.plan-save');
    expect(save.disabled).toBe(true);
    intended = Array.from({ length: PLAN_MAX_POINTS + 1 }, (_, i) => [0, i]);
    onChange();
    expect(save.disabled).toBe(true);
    intended = intended.slice(0, PLAN_MAX_POINTS);
    onChange();
    expect(save.disabled).toBe(false);
    find('.plan-note').value = 'Aim straight';
    save.click();
    expect(setDoc).toHaveBeenCalledExactlyOnceWith('users/student/holePlans/keperra-10', {
        courseSlug: 'keperra', physicalHole: 10, authorUid: 'me', authorRole: 'coach',
        note: 'Aim straight', line: intended.map(([x, y]) => ({ x, y })),
        frame: { origin: { lat: -27, lon: 153 }, bearing: 45 }, updatedAt: expect.any(String),
    });
});
