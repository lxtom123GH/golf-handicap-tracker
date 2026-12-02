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
import { AppState } from '../../src/state.js';
import { initOnCourse, runStatAnalysis, endRoundCleanup } from '../../src/oncourse.js';

describe('REPRO: Locker Room Audio Diary deadlocks after failed upload and Round 2 buttons stay permanently disabled', () => {
    beforeEach(() => {
        h.uploadFail = true;
        vi.spyOn(window, 'alert').mockImplementation(() => {});
        document.body.innerHTML = `
            <div id="oncourse-setup"></div>
            <div id="oncourse-hub" class="hidden"></div>
            <div id="oc-locker-room" class="hidden">
                <button id="btn-post-analyze">Analyze Stats</button>
                <button id="btn-post-audio">Record Audio Diary</button>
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
        await new Promise(r => setTimeout(r, 10));
        btnAudio.click();
        await new Promise(r => setTimeout(r, 10));

        // Tap Upload Diary -> fails
        const uploadBtn = btnAudio.querySelector('.btn-success');
        expect(uploadBtn).not.toBeNull();
        uploadBtn.click();
        await new Promise(r => setTimeout(r, 10));

        // Alert told the user "record it again before uploading", so button must be back in idle/recordable state!
        expect(btnAudio.disabled).toBe(false);
        expect(btnAudio.textContent).toContain('Record');
        btnAudio.click();
        await vi.waitFor(() => expect(btnAudio.textContent).toContain('Stop'));
        btnAudio.click();
        await vi.waitFor(() => expect(btnAudio.querySelector('.btn-success')).toBeTruthy());
        h.uploadFail = false;
        btnAudio.querySelector('.btn-success').click();
        await vi.waitFor(() => expect(btnAudio.textContent).toContain('Saved'));
        endRoundCleanup();
        expect(btnAudio.disabled).toBe(false);
        expect(btnAudio.textContent).toContain('Record');
    });

    it('finishes releasing an old microphone request before starting another round’s recording', async () => {
        let grant;
        AudioService.startRecording.mockClear().mockImplementationOnce(() => new Promise(resolve => { grant = resolve; }));
        AudioService.stopRecording.mockClear();
        initOnCourse();
        const audio = document.getElementById('btn-post-audio');
        audio.click();
        await vi.waitFor(() => expect(grant).toBeTypeOf('function'));
        endRoundCleanup();
        AppState.activeRoundId = 'next-round';
        audio.click();
        expect(AudioService.startRecording).toHaveBeenCalledTimes(1);
        grant();
        await vi.waitFor(() => expect(audio.textContent).toContain('Stop'));
        expect(AudioService.stopRecording).toHaveBeenCalledTimes(1);
        expect(AudioService.startRecording).toHaveBeenCalledTimes(2);
        endRoundCleanup();
    });

    it('keeps a late upload on its original card and leaves the next round ready', async () => {
        let finishUpload;
        AudioService.uploadDiary.mockImplementationOnce(() => new Promise(resolve => { finishUpload = resolve; }));
        initOnCourse();
        const audio = document.getElementById('btn-post-audio');
        audio.click();
        await vi.waitFor(() => expect(audio.textContent).toContain('Stop'));
        audio.click();
        await vi.waitFor(() => expect(audio.querySelector('.btn-success')).toBeTruthy());
        audio.querySelector('.btn-success').click();
        await vi.waitFor(() => expect(finishUpload).toBeTypeOf('function'));
        endRoundCleanup();
        AppState.activeRoundId = 'next-round';
        updateDoc.mockClear();
        finishUpload('https://example.com/diary');
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(updateDoc).toHaveBeenCalledTimes(1);
        expect(doc).toHaveBeenLastCalledWith(expect.anything(), 'whs_rounds', 'r1_u1');
        expect(audio.disabled).toBe(false);
        expect(audio.textContent).toContain('Record');
    });

    it('endRoundCleanup must re-enable #btn-post-analyze for the next round', async () => {
        await runStatAnalysis();
        document.getElementById('btn-close-stats').click();
        expect(document.getElementById('btn-post-analyze').disabled).toBe(true);

        endRoundCleanup();
        expect(document.getElementById('btn-post-analyze').disabled).toBe(false);
    });
});
