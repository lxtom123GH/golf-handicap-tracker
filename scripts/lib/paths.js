import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const repoRoot = fileURLToPath(new URL('../../', import.meta.url));

// Only implicit repository files belong here. Explicit CLI paths use the caller's cwd.
export const repoPath = (...parts) => join(repoRoot, ...parts);
