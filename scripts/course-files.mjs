import { createHash } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// Use SQLite's process lock only for the short local read/modify/publish
// step. The OS releases it even on abrupt exit. Never hold it over a fetch.
export function lockCourseWrites() {
    const lock = new DatabaseSync(join(tmpdir(), 'golf-course-writes.sqlite'), { timeout: 10000 });
    lock.exec('BEGIN IMMEDIATE');
    return lock;
}

// Call under lock. A retry replaces any staging file left by interruption.
export function writeAtomic(path, data) {
    const staging = path + '.building';
    writeFileSync(staging, data);
    renameSync(staging, path);
}

// A photo and its extent are a pair. Keep the previous image readable until
// the new JSON is published, including when a forced refresh is interrupted.
export function publishImagery(coursePath, original, slug, hole, meta, bytes) {
    const lock = lockCourseWrites();
    try {
        const current = JSON.parse(readFileSync(coursePath, 'utf8'));
        const boxes = course => hole ? course.holes[hole]?.bboxWGS84 :
            Object.values(course.holes).map(h => h.bboxWGS84).filter(Boolean);
        if (JSON.stringify(boxes(current)) !== JSON.stringify(boxes(original))) {
            throw new Error('Course coordinates changed during download. Retry with the latest course.');
        }
        const stem = `/courses/imagery/${slug}-${hole || 'context'}`;
        let url = stem + '.jpg';
        if (existsSync('public' + url) && !readFileSync('public' + url).equals(bytes)) {
            const version = createHash('sha256').update(bytes).digest('hex').slice(0, 16);
            url = `${stem}-${version}.jpg`;
        }
        const ex = meta.extent;
        const imagery = {
            url, extent3857: [ex.xmin, ex.ymin, ex.xmax, ex.ymax], px: [meta.width, meta.height],
        };
        if (hole) current.holes[hole].imagery = imagery;
        else current.contextImagery = imagery;
        writeAtomic('public' + url, bytes);
        writeAtomic(coursePath, JSON.stringify(current));
        return imagery;
    } finally {
        lock.close();
    }
}
