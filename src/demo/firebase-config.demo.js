/** @file firebase-config.demo.js — DEMO BUILD ONLY. No project id, key or host. */
import { initializeApp } from './fake-app.js';
import { getAuth } from './fake-auth.js';
import { initializeFirestore } from './fake-firestore.js';
import { getStorage } from './fake-storage.js';
import './banner.js';

const app = initializeApp({});
export const auth = getAuth(app);
export const db = initializeFirestore(app, {});
export const storage = getStorage(app);
export const functions = { demo: true }; // region-pin contract: only the real config builds a Functions instance
