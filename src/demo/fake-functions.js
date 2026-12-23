/** @file fake-functions.js — DEMO BUILD ONLY. Every callable says AI is off. */
export const getFunctions = () => ({ demo: true });
export const connectFunctionsEmulator = () => {};
export const httpsCallable = () => async () => {
    throw Object.assign(new Error('AI is off in the demo.'), { code: 'functions/unavailable' });
};
