// Planned by Claude Opus 5.5 (fable). Executed by Codex.
const oncourseFile = 'tests/oncourse.test.js';
const storageFile = 'tests/rules/storage.test.js';
export const id = value => typeof value === 'string' && /^[a-z0-9][a-z0-9._-]*$/i.test(value);
export const only = (row, fields) => row && typeof row === 'object' && !Array.isArray(row)
    && Object.keys(row).every(key => fields.includes(key));

export function inventoryFor(sha, inventory) {
    if (!/^[a-f0-9]{40}$/.test(sha) || /^0+$/.test(sha)
        || !only(inventory, ['plan', 'sha', 'author', 'files']) || inventory.sha !== sha
        || !id(inventory.author) || !Array.isArray(inventory.files)) return null;

    const groups = { unit: new Map(), firestore: new Map(), storage: new Map() };
    for (const row of inventory.files) {
        if (!only(row, ['file', 'tests']) || !Number.isSafeInteger(row.tests) || row.tests < 1) return null;
        const { file, tests } = row;
        if (typeof file !== 'string' || (file !== oncourseFile
            && !/^tests\/(unit|rules)\/[\w.-]+\.test\.js$/.test(file))) return null;
        const group = file === storageFile ? groups.storage
            : file.startsWith('tests/rules/') ? groups.firestore : groups.unit;
        if (group.has(file)) return null;
        group.set(file, tests);
    }
    if (!groups.unit.has(oncourseFile) || groups.unit.size < 2) return null;
    if (!groups.firestore.size || groups.storage.get(storageFile) !== 8) return null;
    return groups;
}
