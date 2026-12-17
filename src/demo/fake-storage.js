/** @file fake-storage.js — DEMO BUILD ONLY. Uploads are off. */
const off = () => Promise.reject(Object.assign(new Error('Uploads are off in the demo'), { code: 'storage/unauthorized' }));
export const getStorage = () => ({ demo: true });
export const connectStorageEmulator = () => {};
export const ref = (_s, path = '') => ({ fullPath: path });
export const uploadBytes = off;
export const uploadBytesResumable = off;
export const getDownloadURL = off;
export const deleteObject = off;
