import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { storage } from '../../src/firebase-config.js';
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
        vi.spyOn(console, 'log').mockImplementation(() => {});
    });

    it('reuses live input, picks the first supported format and finalizes the recorded chunks', async () => {
        MediaRecorder.isTypeSupported.mockImplementation(type => ['audio/webm', 'audio/mp4'].includes(type));
        await AudioService.requestPermissions();
        await AudioService.startRecording();
        expect(getUserMedia).toHaveBeenCalledExactlyOnceWith({ audio: true });
        expect(MediaRecorder).toHaveBeenCalledWith(stream, { mimeType: 'audio/webm' });
        expect(recorder.start).toHaveBeenCalledOnce();

        recorder.ondataavailable({ data: new Blob([]) });
        expect(AudioService.audioChunks).toHaveLength(0);
        recorder.ondataavailable({ data: new Blob(['abc']) });
        recorder.ondataavailable({ data: new Blob(['de']) });
        const blob = await AudioService.stopRecording();
        expect(blob).toMatchObject({ type: 'audio/webm', size: 5 });
        expect(track.stop).toHaveBeenCalledOnce();
        expect(AudioService.audioChunks).toHaveLength(0);
        await expect(AudioService.stopRecording()).rejects.toThrow('No active recorder');
    });

    it('replaces an ended input and accepts the browser default format', async () => {
        AudioService.stream = { getTracks: () => [{ readyState: 'ended' }] };
        await AudioService.startRecording();
        expect(MediaRecorder).toHaveBeenCalledWith(stream, {});
        await expect(AudioService.stopRecording()).resolves.toMatchObject({ type: 'audio/mp4' });
    });

    it('does not start recording when the microphone is unavailable', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        getUserMedia.mockRejectedValueOnce(new Error('unavailable'));
        await expect(AudioService.startRecording()).rejects.toThrow('Microphone permission required');
        expect(MediaRecorder).not.toHaveBeenCalled();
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

describe('audio diary upload', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(123456);
        vi.spyOn(console, 'log').mockImplementation(() => {});
        ref.mockImplementation((_, fullPath) => ({ fullPath }));
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        vi.clearAllMocks();
    });

    it.each([
        ['audio/ogg;codecs=opus', 'ogg'],
        ['audio/webm', 'webm'],
        ['audio/mp4', 'mp4'],
        ['', 'mp4'],
    ])('stores %j with the matching extension and returns the uploaded reference URL', async (type, ext) => {
        const blob = new Blob(['diary'], { type });
        const path = `audio_diaries/player/round_123456.${ext}`;
        uploadBytes.mockResolvedValueOnce({ ref: 'completed' });
        getDownloadURL.mockResolvedValueOnce('https://example.invalid/diary');
        await expect(AudioService.uploadDiary(blob, 'round')).resolves.toBe('https://example.invalid/diary');
        expect(ref).toHaveBeenCalledWith(storage, path);
        expect(uploadBytes).toHaveBeenCalledWith({ fullPath: path }, blob, { contentType: type || 'audio/mp4' });
        expect(getDownloadURL).toHaveBeenCalledWith('completed');
    });

    it('times out a stalled upload after 30 seconds', async () => {
        uploadBytes.mockReturnValueOnce(new Promise(() => {}));
        const result = AudioService.uploadDiary(new Blob([]), 'round');
        const rejected = expect(result).rejects.toThrow('Upload timed out');
        await vi.advanceTimersByTimeAsync(30000);
        await rejected;
        expect(getDownloadURL).not.toHaveBeenCalled();
    });
});
