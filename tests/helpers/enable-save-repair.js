// Exercise the opt-in implementation with synthetic SDK clients only.
import { vi } from 'vitest';
vi.mock('../../src/save-mode.js', () => ({ saveRepair: true }));
