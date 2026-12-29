import { db } from './firebase-config.js';
import { EMULATOR_PROJECT_ID } from './emulator-project.js';

// firebase-config connects this client to the loopback emulators on exactly
// these two hosts. Decide once at boot, before attaching either save path.
export const saveRepair = import.meta.env.VITE_SAVE_REPAIR === '1'
    && (location.hostname === 'localhost' || location.hostname === '127.0.0.1')
    && db.app.options.projectId === EMULATOR_PROJECT_ID;
