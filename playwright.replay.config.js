// Opt in without adding the interruption matrix to ordinary browser runs.
import base from './playwright.config.js';

export default {
    ...base,
    projects: base.projects.filter(p => p.name === 'phone'),
    testMatch: '**/replay/rounds.bench.js',
    timeout: 300_000,
    fullyParallel: true, // fresh account and context per replay
};
