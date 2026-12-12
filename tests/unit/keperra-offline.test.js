import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { COURSE_DATA } from '../../src/course-data.js';
import { physicalHoleFor } from '../../src/play-mode.js';
import { loadCourseOverlay } from '../../src/hole-overlay.js';

it('covers West 9/9 on a cold failure, retries bad data, then uses the downloaded course', async () => {
    const file = JSON.parse(readFileSync('public/courses/keperra.json', 'utf8'));
    const refreshed = { ...file, name: 'Updated course' };
    const fetch = vi.fn().mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValueOnce({ ok: true, json: async () => ({ holes: {} }) })
        .mockResolvedValueOnce({ ok: true, json: async () => refreshed });
    vi.stubGlobal('fetch', fetch);
    try {
        const fallback = await loadCourseOverlay('keperra');
        expect(fetch).toHaveBeenCalledTimes(1);
        const west = COURSE_DATA['Keperra – West Course (9 holes)']['Blue (Men)'];
        for (let i = 1; i <= 9; i++) {
            expect(fallback.holes[physicalHoleFor(west, i)]).toEqual(file.holes[18 + i]);
        }
        expect(fallback.holes[1]).toBeUndefined();
        expect(fallback.attributions).toEqual(file.attributions);
        expect(await loadCourseOverlay('keperra')).toBe(fallback);
        expect(fetch).toHaveBeenCalledTimes(2);
        expect(await loadCourseOverlay('keperra')).toBe(refreshed);
        expect(await loadCourseOverlay('keperra')).toBe(refreshed);
        expect(fetch).toHaveBeenCalledTimes(3);
        expect(await loadCourseOverlay('ashgrove')).toBeNull();
    } finally {
        vi.unstubAllGlobals();
    }
});
