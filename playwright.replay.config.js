// Opt in without adding the interruption matrix to ordinary browser runs.
import base from './playwright.config.js';

export default {
    ...base,
    // Give the Firebase CLI time to stop its Java child before the next run.
    webServer: base.webServer.map(server => ({
        ...server, gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
    })),
    projects: base.projects.filter(p => p.name === 'phone'),
    testMatch: '**/replay/rounds.bench.js',
    timeout: 900_000, // repeated renderer crashes incur Firestore lease recovery
    use: { ...base.use, trace: 'off' }, // attach the event log instead of hundreds of screenshots
    fullyParallel: true, // fresh account and context per replay
};
