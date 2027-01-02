// @vitest-environment node
import { expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { scriptFixture } from './script-fixture.js';

function courseFixture() {
    const fixture = scriptFixture(['src/geo.js', 'src/course-data.js', 'src/golf-tags.js', 'src/emulator-project.js']);
    fixture.write('public/courses/ashgrove.json', JSON.stringify({
        holes: { 1: { bboxWGS84: [152, -27, 152.01, -26.99] } },
    }));
    fixture.write('stub.mjs', `
        globalThis.fetch = async () => ({
            ok: true,
            json: () => ({ elements: [], href: 'fixture', width: 2, height: 2,
                extent: { xmin: 1, ymin: 2, xmax: 3, ymax: 4 } }),
            arrayBuffer: () => Buffer.from('image'),
        });
    `);
    return fixture;
}

it('writes OSM output in the checkout', () => {
    const { run, path } = courseFixture();
    const result = run('fetch-osm-holes.mjs', ['ashgrove']);
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(readFileSync(path('public/courses/ashgrove.json'))).slug).toBe('ashgrove');
});

it.each([
    ['fetch-hole-imagery.mjs', '1'],
    ['fetch-course-context-imagery.mjs', 'context'],
])('%s writes imagery where the course URL points', (script, suffix) => {
    const { run, path } = courseFixture();
    const result = run(script, ['ashgrove']);
    expect(result.status, result.stderr).toBe(0);
    const course = JSON.parse(readFileSync(path('public/courses/ashgrove.json')));
    const { url } = course.contextImagery ?? course.holes[1].imagery;
    expect(url).toBe(`/courses/imagery/ashgrove-${suffix}.jpg`);
    expect(readFileSync(path('public', url), 'utf8')).toBe('image');
});

it('loads the Functions package entry and previews a demo trace before writing it', () => {
    const { run, path, write } = courseFixture();
    write('functions/node_modules/firebase-admin/package.json', '{"main":"fixture.cjs"}');
    write('functions/node_modules/firebase-admin/fixture.cjs', `
        const trace = { features: { meta: { physicalHole: 1 }, features: [] } };
        const user = { collection: () => ({ where: () => ({
            get: async () => ({ docs: [{ data: () => trace }] }),
        }) }) };
        exports.initializeApp = ({ projectId }) => {
            console.log(projectId, process.env.FIRESTORE_EMULATOR_HOST);
        };
        exports.firestore = () => ({ collection: () => ({ listDocuments: async () => [user] }) });
    `);
    const args = ['--course', 'ashgrove', '--emulator'];
    const preview = run('export-hand-traces.mjs', args, { EMU_FIRESTORE_PORT: '18080' });
    expect(preview.status, preview.stderr).toBe(0);
    expect(preview.stdout).toContain('demo-golf-tracker 127.0.0.1:18080');
    expect(preview.stdout).toContain('[dry-run] hole 1');
    const output = path('public/courses/ashgrove.traced.json');
    expect(existsSync(output)).toBe(false);
    const result = run('export-hand-traces.mjs', [...args, '--write']);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('demo-golf-tracker 127.0.0.1:8080');
    expect(JSON.parse(readFileSync(output)).holes[1].features.source.provider).toBe('hand-trace');
});

it('explains the optional Functions dependency when absent', () => {
    const { run, write } = courseFixture();
    // Block fallback to any real SDK installed above the temp directory.
    write('functions/node_modules/firebase-admin/package.json', '{"exports":"./missing.cjs"}');
    const result = run('export-hand-traces.mjs', ['--course', 'ashgrove', '--emulator']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Install the dependencies in functions/');
});
