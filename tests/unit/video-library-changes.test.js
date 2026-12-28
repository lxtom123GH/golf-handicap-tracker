import { expect, it, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { initVideos } from '../../src/videos.js';

const clips = vi.hoisted(() => new Map());
vi.mock('../../src/firebase-config.js', () => ({
    db: {}, storage: {}, auth: { currentUser: { uid: 'player' } }, functions: {}
}));
vi.mock('firebase/firestore', () => ({
    collection: vi.fn(), query: vi.fn(), where: vi.fn(), orderBy: vi.fn(),
    doc: (_, __, id) => id, getDoc: async () => ({ exists: () => false }),
    getDocs: async () => ({
        empty: !clips.size,
        docs: [...clips].map(([id, clip]) => ({ id, data: () => clip }))
    }),
    addDoc: async (_, clip) => { clips.set(clip.note, clip); return { id: clip.note }; },
    deleteDoc: async id => clips.delete(id),
    serverTimestamp: vi.fn(), increment: vi.fn(), updateDoc: vi.fn()
}));
vi.mock('firebase/storage', () => ({
    ref: (_, path) => path, getDownloadURL: async path => '/' + path,
    uploadBytesResumable: () => ({ on: (_, progress, reject, finish) => finish() }),
    deleteObject: async () => {}
}));
vi.mock('../../src/modules/score-input.js', () => ({ showToast: vi.fn() }));
const el = id => document.getElementById(id);
afterEach(() => vi.restoreAllMocks());

it('keeps Compare and the empty message in sync with uploads and deletes on the open tab', async () => {
    const markup = new DOMParser().parseFromString(readFileSync('index.html', 'utf8'), 'text/html');
    document.body.replaceChildren(markup.getElementById('video-section'));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({});
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    initVideos();
    const open = () => window.dispatchEvent(new CustomEvent('stateChange', {
        detail: { property: 'activeTab', newValue: 'tab-practice' }
    }));
    open();
    const a = el('compare-select-a'), b = el('compare-select-b');
    await vi.waitFor(() => expect(a.options).toHaveLength(1));
    Object.defineProperty(el('video-file-input'), 'files', {
        value: [new File(['clip'], 'swing.webm', { type: 'video/webm' })]
    });
    for (const note of ['front', 'side']) {
        el('video-note-input').value = note;
        el('btn-upload-video').click();
        await vi.waitFor(() => expect(el('btn-upload-video').disabled).toBe(false));
    }
    expect.soft(a.options).toHaveLength(3);
    expect.soft(b.options).toHaveLength(3);
    open();
    await vi.waitFor(() => expect(a.options).toHaveLength(3));
    a.selectedIndex = 1;
    b.selectedIndex = 2;
    el('btn-load-compare').click();
    const stage = el('compare-stage');
    await vi.waitFor(() => expect(stage.classList.contains('hidden')).toBe(false));
    // Changing a picker alone does not replace the pair already in the players.
    a.selectedIndex = 0;
    for (const remaining of [1, 0]) {
        document.querySelector('.vid-delete').click();
        await vi.waitFor(() => expect(document.querySelectorAll('.vid-delete')).toHaveLength(remaining));
        expect.soft(a.options).toHaveLength(remaining + 1);
        expect.soft(b.options).toHaveLength(remaining + 1);
        expect.soft(stage.classList.contains('hidden')).toBe(true);
        expect.soft(stage.querySelectorAll('video[src]')).toHaveLength(0);
    }
    expect(el('video-library').textContent).toContain('No swing videos yet');
});

it('lists every clip when a stored note is a number', async () => {
    clips.clear();
    clips.set('text', { note: 'front', path: 'videos/player/1.mp4' });
    clips.set('number', { note: 7, path: 'videos/player/2.mp4' });
    const markup = new DOMParser().parseFromString(readFileSync('index.html', 'utf8'), 'text/html');
    document.body.replaceChildren(markup.getElementById('video-section'));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({});
    initVideos();
    window.dispatchEvent(new CustomEvent('stateChange', {
        detail: { property: 'activeTab', newValue: 'tab-practice' }
    }));
    await vi.waitFor(() => expect(document.querySelectorAll('.vid-delete')).toHaveLength(2));
    expect([...el('compare-select-a').options].at(-1).textContent).toContain('7');
});
