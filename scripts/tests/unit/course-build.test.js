// @vitest-environment node
import { expect, it, onTestFinished } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { KEPERRA_GPS } from '../../../src/course-data.js';

// Run the real CLI (including the OSM script's shebang) in an empty workspace.
// The preload serves only the supplied responses and records request order.
function build(script, args, holes, responses) {
    const dir = mkdtempSync(join(tmpdir(), 'course-build-'));
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
    mkdirSync(join(dir, 'public/courses'), { recursive: true });
    const course = join(dir, 'public/courses', args[0] + '.json');
    if (holes) writeFileSync(course, JSON.stringify({ holes }));
    const preload = join(dir, 'offline.mjs');
    writeFileSync(preload, `
        import { writeFileSync } from 'node:fs';
        const responses = ${JSON.stringify(responses)};
        const requests = [];
        globalThis.fetch = async url => {
            requests.push(url);
            writeFileSync('requests.json', JSON.stringify(requests));
            if (!responses.length) throw new Error('Unexpected download');
            const data = responses.shift();
            return Array.isArray(data) ? new Response(Uint8Array.from(data)) : Response.json(data);
        };
    `);
    const cli = fileURLToPath(new URL('../../' + script, import.meta.url));
    execFileSync(process.execPath, ['--import', pathToFileURL(preload).href, cli, ...args], {
        cwd: dir, timeout: 15000,
    });
    const requests = JSON.parse(readFileSync(join(dir, 'requests.json'), 'utf8'));
    return { course: JSON.parse(readFileSync(course, 'utf8')), requests, dir };
}

const image = {
    href: 'synthetic-image', width: 900, height: 300,
    extent: { xmin: 1, ymin: 2, xmax: 4, ymax: 3 },
};

it('frames the union of the holes with metre padding and stores the returned pixel grid', () => {
    const { course, requests } = build('fetch-course-context-imagery.mjs',
        ['sample', '--pad', '50', '--px', '1200'], {
            1: { bboxWGS84: [0, 0, 0.001, 0.001] },
            2: { bboxWGS84: [0.002, 0, 0.004, 0.001] },
        }, [image, [1, 2, 3]]);

    const params = new URL(requests[0]).searchParams;
    expect(params.get('bboxSR')).toBe('3857');
    expect(params.get('bbox').split(',').map(n => Math.round(Number(n)))).toEqual([-50, -50, 495, 161]);
    expect(params.get('size')).toBe('1200,465');
    expect(course.contextImagery).toEqual({
        url: '/courses/imagery/sample-context.jpg', extent3857: [1, 2, 4, 3], px: [900, 300],
    });
});

it('fetches only requested holes missing imagery and links the saved bytes to their hole', () => {
    const cached = { imagery: { url: 'cached' }, bboxWGS84: [0, 0, 1, 1] };
    const wanted = { bboxWGS84: [0, 0, 0.001, 0.002] };
    const { course, requests, dir } = build('fetch-hole-imagery.mjs', ['sample', '1', '2'],
        { 1: cached, 2: wanted, 3: wanted }, [image, [1, 2, 3]]);

    expect(requests).toEqual([expect.any(String), image.href]);
    const params = new URL(requests[0]).searchParams;
    expect(params.get('bboxSR')).toBe('4326');
    expect(params.get('size')).toBe('512,1024');
    const { holes } = course;
    expect(holes[1]).toEqual(cached);
    expect(holes[3]).toEqual(wanted);
    expect(holes[2].imagery).toEqual({
        url: '/courses/imagery/sample-2.jpg', extent3857: [1, 2, 4, 3], px: [900, 300],
    });
    expect(readFileSync(join(dir, 'public/courses/imagery/sample-2.jpg'))).toEqual(Buffer.from([1, 2, 3]));
});

it('matches a Keperra OSM hole to the physical green and closes its GeoJSON bunker', () => {
    const [lat, lon, frontLat, frontLon, backLat, backLon] = KEPERRA_GPS[10];
    const tee = { lat: lat - 0.003, lon };
    const corner = { lat: lat - 0.0001, lon };
    const elements = [
        { type: 'way', id: 1, tags: { golf: 'hole', ref: '1' }, geometry: [tee, { lat, lon }] },
        { type: 'way', id: 2, tags: { golf: 'bunker' }, geometry: [
            corner, { lat, lon: lon + 0.0001 }, { lat, lon: lon - 0.0001 },
        ] },
    ];
    const { course: { holes } } = build('fetch-osm-holes.mjs', ['keperra'], null, [{ elements }]);
    expect(Object.keys(holes)).toEqual(['10']);
    expect(holes[10].green).toEqual({
        centre: { lat, lon }, source: 'app-gps',
        front: { lat: frontLat, lon: frontLon }, back: { lat: backLat, lon: backLon },
    });
    const [bunker] = holes[10].features.features;
    expect(bunker.properties.golf).toBe('bunker');
    expect(bunker.geometry.coordinates[0]).toEqual([
        [lon, corner.lat], [lon + 0.0001, lat], [lon - 0.0001, lat], [lon, corner.lat],
    ]);
});
