import { readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const point = p => Number.isFinite(p?.lat) && Number.isFinite(p?.lon);
const coordinate = p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);

// Check the input shape before the validator does geometry maths or the
// merger replaces a feature. Existing courses can have larger OSM polygons.
export function readCourse(path, { traced = false } = {}) {
    function fail(reason) {
        console.error(`${path}: ${reason}`);
        process.exit(1);
    }
    let course;
    try {
        const text = readFileSync(path, 'utf8');
        if (!text.trim()) fail('empty course file');
        course = JSON.parse(text);
    } catch (error) {
        fail(error instanceof SyntaxError ? 'invalid course JSON' : error.message);
    }
    if (!record(course?.holes) || (traced && !Object.keys(course.holes).length)) {
        fail('expected a holes object keyed by hole number' + (traced ? ' with at least one hole' : ''));
    }
    if (course.attributions !== undefined && !Array.isArray(course.attributions)) fail('invalid attributions');
    for (const [key, hole] of Object.entries(course.holes)) {
        const invalid = reason => fail(`hole ${key}: ${reason}`);
        if (!/^[1-9]\d*$/.test(key) || !Number.isSafeInteger(Number(key)) || !record(hole)) invalid('invalid hole record');
        const features = hole.features?.features;
        if (hole.features != null && (!Array.isArray(features) || !features.every(record))) invalid('invalid features list');
        if (!traced) continue;
        for (const name of ['line', 'fairwayLine']) {
            const line = hole[name];
            if (line != null && (!Array.isArray(line) || !line.every(point))) invalid(`invalid ${name} points`);
        }
        if (hole.tee && !point(hole.tee)) invalid('invalid tee coordinates');
        if (hole.green?.centre && !point(hole.green.centre)) invalid('invalid green coordinates');
        for (const feature of features || []) {
            const kind = feature.properties?.golf;
            if (typeof kind !== 'string' || !kind) invalid('missing feature kind');
            const geometry = feature.geometry;
            if (geometry?.type === 'Point' && coordinate(geometry.coordinates)) continue;
            const rings = geometry?.coordinates;
            if (geometry?.type !== 'Polygon' || !Array.isArray(rings) || !rings.length) invalid(`${kind}: invalid geometry`);
            for (const ring of rings) {
                if (!Array.isArray(ring) || ring.length < 4 || !ring.every(coordinate)) invalid(`${kind}: invalid polygon`);
                if (ring.length > 200) invalid(`${kind}: ${ring.length} vertices (max 200)`);
                if (ring[0][0] !== ring.at(-1)[0] || ring[0][1] !== ring.at(-1)[1]) invalid(`${kind}: open polygon`);
            }
        }
    }
    return course;
}

// Keep the previous file readable until the complete replacement is ready.
// A sibling temporary file keeps the rename on the same filesystem.
export function replaceCourseFile(path, contents) {
    const temp = `${path}.${randomUUID()}.tmp`;
    try {
        writeFileSync(temp, contents, { flag: 'wx', flush: true });
        renameSync(temp, path);
    } catch (error) {
        if (error.code !== 'EEXIST') {
            try { unlinkSync(temp); } catch (cleanup) {
                if (cleanup.code !== 'ENOENT') console.warn(`Could not remove ${temp}: ${cleanup.message}`);
            }
        }
        console.error(`Could not replace ${path}: ${error.message}`);
        process.exit(1);
    }
}
