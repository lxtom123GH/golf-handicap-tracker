import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioService } from '../../src/services/audioService.js';

vi.mock('../../src/firebase-config.js', () => ({ auth: { currentUser: { uid: 'player' } }, storage: {} }));
vi.mock('firebase/storage', () => ({ ref: vi.fn(), uploadBytes: vi.fn(), getDownloadURL: vi.fn() }));

describe('audio diary recording', () => {
    let track, stream, getUserMedia, recorder;

    beforeEach(() => {
        track = { readyState: 'live', stop: vi.fn() };
        stream = { getTracks: () => [track] };
        getUserMedia = vi.fn().mockResolvedValue(stream);
        vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
        recorder = { start: vi.fn(), stop: vi.fn(() => recorder.onstop()) };
        vi.stubGlobal('MediaRecorder', vi.fn(function (_, options) {
            recorder.mimeType = options.mimeType || 'audio/mp4';
            return recorder;
        }));
        MediaRecorder.isTypeSupported = vi.fn(() => false);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        Object.assign(AudioService, { stream: null, mediaRecorder: null, audioChunks: [] });
    });

    it.each(['constructor', 'start'])('releases the microphone when %s fails', async stage => {
        const fail = () => { throw new Error('recorder unavailable'); };
        if (stage === 'constructor') MediaRecorder.mockImplementationOnce(function () { fail(); });
        else recorder.start.mockImplementationOnce(fail);

        await expect(AudioService.startRecording()).rejects.toThrow('recorder unavailable');
        expect(track.stop).toHaveBeenCalledOnce();
        expect(AudioService.stream).toBeNull();
        await expect(AudioService.stopRecording()).rejects.toThrow('No active recorder');
    });
});
