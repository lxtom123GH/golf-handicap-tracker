import { beforeEach, expect, it, vi } from 'vitest';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { loadCourseOverlay, mountHoleOverlay } from '../../src/hole-overlay.js';
import { mountHolePlanCard } from '../../src/modules/hole-plan-card.js';

vi.mock('../../src/firebase-config.js', () => ({ db: {} }));
vi.mock('../../src/state.js', () => ({ AppState: { currentUser: { uid: 'player' } } }));
vi.mock('firebase/firestore', () => ({
    doc: vi.fn((_db, ...path) => path.join('/')), getDoc: vi.fn(),
    setDoc: vi.fn(async () => {}), deleteDoc: vi.fn(),
}));
vi.mock('../../src/hole-overlay.js', () => ({
    loadCourseOverlay: vi.fn(), mountHoleOverlay: vi.fn(),
}));

let root;
const field = name => root.querySelector('.plan-' + name);
const select = (name, value) => {
    field(name).value = value;
    field(name).dispatchEvent(new Event('change'));
};
const savedPlan = note => ({
    exists: () => true, data: () => ({ note, line: [{ x: 0, y: 0 }, { x: 1, y: 100 }] }),
});

beforeEach(() => {
    vi.clearAllMocks();
    root = document.createElement('div');
    document.body.replaceChildren(root);
    loadCourseOverlay.mockResolvedValue({ holes: { 1: {}, 2: {} } });
    getDoc.mockResolvedValue(savedPlan('Second hole'));
    mountHoleOverlay.mockImplementation(() => {
        let curves = {};
        return {
            frame: { origin: [0, 0], bearing: 0 }, destroy: vi.fn(), setPlan: vi.fn(),
            getCurves: () => curves, setCurves: next => { curves = next; },
        };
    });
});

it('keeps the selected hole and its editable line when an earlier plan read finishes last', async () => {
    const earlier = Promise.withResolvers();
    getDoc.mockReturnValueOnce(earlier.promise);
    mountHolePlanCard(root, { authorRole: 'self', targetUid: 'player' });
    await vi.waitFor(() => expect(getDoc).toHaveBeenCalledOnce());
    select('hole-select', '2');
    await vi.waitFor(() => expect(field('note').value).toBe('Second hole'));
    const canvas = mountHoleOverlay.mock.results.at(-1).value;
    canvas.setCurves({ intended: [[0, 0], [4, 120]] });
    mountHoleOverlay.mock.calls.at(-1)[2].onChange();
    field('note').value = 'New line for hole two';

    earlier.resolve(savedPlan('First hole'));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(field('note').value).toBe('New line for hole two');
    field('save').click();
    expect(setDoc).toHaveBeenCalledWith('users/player/holePlans/keperra-2', expect.objectContaining({
        note: 'New line for hole two', line: [{ x: 0, y: 0 }, { x: 4, y: 120 }],
    }));
});

it('ignores a late course map when populating the hole selector', async () => {
    const earlier = Promise.withResolvers();
    loadCourseOverlay.mockReturnValueOnce(earlier.promise);
    mountHolePlanCard(root, { authorRole: 'self', targetUid: 'player' });
    select('course-select', 'ashgrove');
    await vi.waitFor(() => expect(field('note').value).toBe('Second hole'));
    earlier.resolve({ holes: { 10: {}, 11: {} } });
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(Array.from(field('hole-select').options, option => option.value)).toEqual(['1', '2']);
    expect(doc).toHaveBeenCalledTimes(1);
});
