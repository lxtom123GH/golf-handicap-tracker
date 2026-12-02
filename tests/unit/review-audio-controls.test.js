import { describe, it, expect, beforeEach, vi } from 'vitest';

const h = vi.hoisted(() => ({
    uploadFail: true,
}));

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: { currentUser: { uid: 'u1' } }, functions: {} }));
vi.mock('firebase/firestore', () => ({
    collection: vi.fn(), query: vi.fn(), where: vi.fn(), orderBy: vi.fn(),
    onSnapshot: vi.fn(), addDoc: vi.fn(), serverTimestamp: vi.fn(), setDoc: vi.fn(),
    doc: vi.fn(), updateDoc: vi.fn(), getDoc: vi.fn(),
    getDocs: vi.fn(async () => ({ forEach: () => {} })),
    writeBatch: vi.fn(), deleteDoc: vi.fn(),
}));
vi.mock('firebase/functions', () => ({
    httpsCallable: vi.fn(() => async () => ({ data: { answer: 'Great round!' } })),
}));
vi.mock('../../src/services/audioService.js', () => ({
    AudioService: {
        startRecording: vi.fn(async () => {}),
        stopRecording: vi.fn(async () => new Blob(['audio'], { type: 'audio/webm' })),
        uploadDiary: vi.fn(async () => {
            if (h.uploadFail) throw new Error('network error');
            return 'https://example.com/audio.webm';
        }),
    },
}));

import { AudioService } from '../../src/services/audioService.js';
import { doc, updateDoc } from 'firebase/firestore';
let AppState, initOnCourse, runStatAnalysis, endRoundCleanup;

describe('REPRO: Locker Room Audio Diary deadlocks after failed upload and Round 2 buttons stay permanently disabled', () => {
    beforeEach(async () => {
        vi.resetModules();
        vi.clearAllMocks();
        ({ AppState } = await import('../../src/state.js'));
        ({ initOnCourse, runStatAnalysis, endRoundCleanup } = await import('../../src/oncourse.js'));
        h.uploadFail = true;
        vi.spyOn(window, 'alert').mockImplementation(() => {});
        document.body.innerHTML = `
            <div id="oncourse-setup"></div>
            <div id="oncourse-hub" class="hidden"></div>
            <div id="oc-locker-room" class="hidden">
                <button id="btn-post-analyze">Analyze Stats</button>
                <button id="btn-post-audio">Record Audio Diary</button>
                <div id="audio-review-actions" class="hidden"></div>
                <button id="btn-post-home">Home</button>
            </div>
            <div id="stat-analysis-modal" class="hidden">
                <div id="stat-analysis-results"></div>
                <button id="btn-close-stats">Close</button>
            </div>
        `;
        AppState.currentUser = { uid: 'u1' };
        AppState.activeRoundId = 'r1';
        AppState.currentCoursePars = [4];
        AppState.liveRoundGroups = [{ uid: 'u1', name: 'Alex', scores: { 1: 4 }, simpleStats: {}, compStats: {} }];
    });

    it('after a failed audio upload, the user must be returned to an enabled Record button (not a dead disabled container)', async () => {
        initOnCourse();
        const btnAudio = document.getElementById('btn-post-audio');

        // Start recording -> Stop recording -> Review state
        btnAudio.click();
        await vi.waitFor(() => expect(btnAudio.textContent).toContain('Stop'));
        btnAudio.click();
        await vi.waitFor(() => expect(document.querySelector('#oc-locker-room .btn-success')).toBeTruthy());

        // Tap Upload Diary -> fails
        const uploadBtn = document.querySelector('#oc-locker-room .btn-success');
        expect(uploadBtn).not.toBeNull();
        uploadBtn.click();
        await vi.waitFor(() => expect(window.alert).toHaveBeenCalled());

        // Alert told the user "record it again before uploading", so button must be back in idle/recordable state!
        expect(btnAudio.disabled).toBe(false);
        expect(btnAudio.textContent).toContain('Record');
        expect(btnAudio.classList.contains('hidden')).toBe(false);
    });

    it('endRoundCleanup must re-enable #btn-post-analyze for the next round', async () => {
        await runStatAnalysis();
        document.getElementById('btn-close-stats').click();
        expect(document.getElementById('btn-post-analyze').disabled).toBe(true);

        endRoundCleanup();
        expect(document.getElementById('btn-post-analyze').disabled).toBe(false);
    });

    it('keeps an upload attached to the round where it started', async () => {
        let finish;
        AudioService.uploadDiary.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
        initOnCourse();
        const button = document.getElementById('btn-post-audio');
        button.click();
        await vi.waitFor(() => expect(button.textContent).toContain('Stop'));
        button.click();
        await vi.waitFor(() => expect(document.querySelector('#oc-locker-room .btn-success')).toBeTruthy());
        document.querySelector('#oc-locker-room .btn-success').click();
        endRoundCleanup();
        AppState.activeRoundId = 'r2';
        finish('synthetic-url');
        await vi.waitFor(() => expect(updateDoc).toHaveBeenCalled());
        expect(doc).toHaveBeenCalledWith({}, 'whs_rounds', 'r1_u1');
        expect(button.textContent).toContain('Record');
        expect(button.disabled).toBe(false);
    });

    it('stops a microphone granted after leaving the locker room', async () => {
        let grant;
        AudioService.startRecording.mockImplementationOnce(() => new Promise(resolve => { grant = resolve; }));
        initOnCourse();
        const button = document.getElementById('btn-post-audio');
        button.click();
        endRoundCleanup();
        grant();
        await vi.waitFor(() => expect(AudioService.stopRecording).toHaveBeenCalledTimes(1));
        expect(button.textContent).toContain('Record');
        expect(button.disabled).toBe(false);
    });
});
