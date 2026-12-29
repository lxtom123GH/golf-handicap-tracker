import { beforeEach, expect, it, vi } from 'vitest';
import { initVideos } from '../../src/videos.js';

const state = vi.hoisted(() => ({ objects: new Set(), videos: new Map(), usage: 0, fail: '', ids: 0 }));
vi.mock('../../src/firebase-config.js', () => ({ db: {}, storage: {}, auth: { currentUser: { uid: 'u' } }, functions: {} }));
vi.mock('../../src/modules/score-input.js', () => ({ showToast: vi.fn() }));
vi.mock('firebase/storage', () => ({
    ref: (_storage, path) => path,
    uploadBytesResumable: path => ({
        on: (_event, _progress, reject, complete) => {
            if (state.objects.has(path)) return reject(new Error('object already exists'));
            state.objects.add(path);
            complete();
        },
    }),
    getMetadata: async path => {
        if (!state.objects.has(path)) throw Object.assign(new Error(), { code: 'storage/object-not-found' });
        return { size: 3 };
    },
}));
vi.mock('firebase/firestore', () => ({
    collection: (_db, name) => name,
    doc: (_db, name, id) => ({ id: id ?? String(++state.ids) }),
    serverTimestamp: () => 'now',
    getDoc: async () => ({ exists: () => true, data: () => ({ videoBytesUsed: state.usage }) }),
    query: (_col, ...filters) => filters, where: (...args) => args, orderBy: vi.fn(), documentId: () => 'id',
    getDocs: async () => ({ docs: [], empty: true }),
    getDocsFromServer: async filters => ({ empty: !state.videos.has(filters.find(f => f[0] === 'id')[2]) }),
    increment: bytes => bytes,
    addDoc: async (_col, data) => {
        const id = String(++state.ids);
        state.videos.set(id, data);
        return { id };
    },
    updateDoc: async (_ref, data) => {
        if (state.fail) throw new Error('usage write refused');
        state.usage += data.videoBytesUsed;
    },
    writeBatch: () => {
        let metadata, bytes;
        return {
            set: (ref, row) => { metadata = [ref.id, row]; },
            update: (_ref, data) => { bytes = data.videoBytesUsed; },
            commit: async () => {
                if (state.fail === 'refused') throw new Error('usage write refused');
                state.videos.set(...metadata);
                state.usage += bytes;
                if (state.fail === 'lost-ack') throw new Error('connection interrupted');
            },
        };
    },
}));

function mount(file) {
    document.body.innerHTML = '<input id="video-file-input" type="file"><button id="btn-upload-video"></button>'
        + '<div id="video-upload-status"></div><div id="video-library"></div>';
    Object.defineProperty(document.querySelector('input'), 'files', { value: [file] });
    initVideos();
    return document.querySelector('button');
}
async function upload(btn) {
    btn.click();
    await vi.waitFor(() => expect(btn.disabled).toBe(false));
}
beforeEach(() => {
    state.fail = '';
    state.videos.clear(); state.objects.clear(); state.usage = 0; state.ids = 0;
    localStorage.clear(); sessionStorage.clear();
});
it('submits one upload when the same control receives two events', async () => {
    const button = mount(new File(['abc'], 'once.mp4', { type: 'video/mp4', lastModified: 45 }));
    button.dispatchEvent(new Event('click'));
    button.dispatchEvent(new Event('click'));
    await vi.waitFor(() => expect(button.disabled).toBe(false));
    expect(state.objects.size).toBe(1);
    expect(state.videos.size).toBe(1);
    expect(state.usage).toBe(3);
});
it.each(['refused', 'lost-ack'])('resumes the same clip after a %s metadata commit', async failure => {
    const file = () => new File(['abc'], 'test.mp4', { type: 'video/mp4', lastModified: 42 });
    state.fail = failure;
    await upload(mount(file()));
    expect(state.objects.size).toBe(1);
    if (failure === 'refused') {
        expect.soft(state.videos.size).toBe(0);
        expect(state.usage).toBe(0);
    }
    state.fail = '';
    await upload(mount(file()));
    expect(state.objects.size).toBe(1);
    expect(state.videos.size).toBe(1);
    expect(state.usage).toBe(3);
});
