import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pointInRing, distanceM } from '../../src/geo.js';
import { courseSlugFor, mercatorToLonLat } from '../../src/hole-overlay.js';
import { BLUE_METRES } from '../../src/course-preview.js';

const course = JSON.parse(readFileSync('public/courses/gungahlin.json', 'utf8'));
const holes = Object.values(course.holes);
const ll = p => [p.lat, p.lon];
const feature = (h, kind) => h.features.features.filter(f => f.properties.golf === kind);
const ring = f => f.geometry.coordinates[0].map(([lon, lat]) => [lat, lon]);

describe('Gungahlin practice map', () => {
    it('keeps the practice dataset off the live scoring / green-target path', () => {
        expect(courseSlugFor(course.name)).toBeNull();
        expect(course.source.draft).toBe(true);
        expect(course.source.licence).toBe('ODbL');
        expect(holes.every(h => h.handicap === null && !h.imagery)).toBe(true);
    });

    it('keeps the Blue card separate from mapped measurements', () => {
        expect(holes.map(h => h.par)).toEqual([4,4,3,4,3,5,4,5,4,4,3,4,5,4,4,5,3,4]);
        expect(BLUE_METRES).toHaveLength(18);
        expect(BLUE_METRES.reduce((a,b) => a+b)).toBe(6119);
        expect(BLUE_METRES[16]).toBe(135);
        const h = course.holes[17];
        expect(distanceM(ll(h.tee), ll(h.green.centre))).toBeGreaterThan(150);
    });

    it('ships attributed local relief matching the extent and recorded checksum', () => {
        const { terrain } = course;
        expect(terrain.url).toBe('/courses/imagery/gungahlin-srtm.png');
        expect(terrain.attribution).toMatch(/Geoscience Australia/);
        const bytes = readFileSync('public' + terrain.url);
        expect(createHash('sha256').update(bytes).digest('hex')).toBe(terrain.sha256);
        expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual(terrain.px);
        const [x0, y0, x1, y1] = terrain.extent3857;
        const [w, s] = mercatorToLonLat(x0, y0), [e, n] = mercatorToLonLat(x1, y1);
        for (const h of holes) for (const { lat, lon } of [h.tee, h.green.centre]) {
            expect(lon > w && lon < e && lat > s && lat < n).toBe(true);
        }
    });

    it.each(Array.from({length:18}, (_, idx) => idx+1))('hole %i has a physical tee, green and fairway', n => {
        const h = course.holes[n];
        expect(h.number).toBe(n);
        expect(feature(h, 'tee')).toHaveLength(1);
        expect(feature(h, 'green')).toHaveLength(1);
        expect(feature(h, 'fairway').length).toBeGreaterThan(0);
        expect(pointInRing(ll(h.tee), ring(feature(h, 'tee')[0]))).toBe(true);
        expect(pointInRing(ll(h.green.centre), ring(feature(h, 'green')[0]))).toBe(true);
        const [front, centre, back] = ['front','centre','back'].map(key => distanceM(ll(h.tee), ll(h.green[key])));
        expect(front < centre && centre < back).toBe(true);
    });
});
