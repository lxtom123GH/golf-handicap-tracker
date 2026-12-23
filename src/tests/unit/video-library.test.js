import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { deleteDoc, getDocs, updateDoc } from 'firebase/firestore';
import { deleteObject } from 'firebase/storage';
import { showToast } from '../../modules/score-input.js';
import { renderVideoLibrary } from '../../videos.js';

vi.mock('../../firebase-config.js', () => ({ db: {}, storage: {}, auth: {}, functions: {} }));
vi.mock('../../modules/score-input.js', () => ({ showToast: vi.fn() }));
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));
vi.mock('firebase/storage', () => ({
    ref: (_, path) => path, getDownloadURL: async () => 'blob:synthetic', deleteObject: vi.fn(),
}));
vi.mock('firebase/firestore', () => ({
    collection: vi.fn(), where: vi.fn(), orderBy: vi.fn(), query: vi.fn(), getDocs: vi.fn(),
    doc: (_, ...path) => path.join('/'), deleteDoc: vi.fn(), updateDoc: vi.fn(),
    increment: amount => ({ increment: amount }),
}));

let library;
const click = selector => library.querySelector(selector).click();

beforeEach(async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
        clearRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(),
    });
    const clip = { uid: 'me', bytes: 2048, path: 'videos/me/swing.mp4' };
    getDocs.mockResolvedValue({ docs: [{ id: 'clip', data: () => clip }] });
    library = document.createElement('div');
    await renderVideoLibrary('me', library, { canDelete: true });
});

afterEach(() => {
    vi.restoreAllMocks();
    vi.resetAllMocks();
});

it('normalises drawn lines, clamps overshoot and skips taps, inactive drags and undone lines', async () => {
    const canvas = library.querySelector('canvas');
    canvas.getBoundingClientRect = () => ({ left: 10, top: 20, width: 200, height: 100 });
    const dragTo = (x, y) => {
        canvas.dispatchEvent(new MouseEvent('pointerdown', { clientX: 60, clientY: 70 }));
        canvas.dispatchEvent(new MouseEvent('pointerup', { clientX: x, clientY: y }));
    };
    dragTo(90, 75);
    click('.vid-annotate');
    dragTo(60, 70);
    dragTo(250, 0);
    dragTo(110, 95);
    click('.vid-anno-undo');
    click('.vid-anno-save');
    await vi.waitFor(() => expect(showToast).toHaveBeenCalledOnce());
    expect(updateDoc).toHaveBeenCalledExactlyOnceWith('videos/clip', {
        annotations: [{ x1: 0.25, y1: 0.5, x2: 1, y2: 0 }],
    });
});

it('keeps the clip and usage unchanged on a failed delete, then recovers if the file is gone', async () => {
    deleteObject.mockRejectedValueOnce({ code: 'storage/retry-limit-exceeded' })
        .mockRejectedValueOnce({ code: 'storage/object-not-found' });
    click('.vid-delete');
    await vi.waitFor(() => expect(showToast).toHaveBeenCalledOnce());
    expect(library.querySelector('video')).not.toBeNull();
    expect(deleteDoc).not.toHaveBeenCalled();
    expect(updateDoc).not.toHaveBeenCalled();

    click('.vid-delete');
    await vi.waitFor(() => expect(library.querySelector('video')).toBeNull());
    expect(deleteObject).toHaveBeenLastCalledWith('videos/me/swing.mp4');
    expect(deleteDoc).toHaveBeenCalledExactlyOnceWith('videos/clip');
    expect(updateDoc).toHaveBeenCalledExactlyOnceWith('users/me', { videoBytesUsed: { increment: -2048 } });
});
