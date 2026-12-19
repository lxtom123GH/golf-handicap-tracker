import { renameSync, writeFileSync } from 'node:fs';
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
