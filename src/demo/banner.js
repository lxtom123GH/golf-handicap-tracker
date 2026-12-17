/** @file banner.js — DEMO BUILD ONLY. A fixed bar saying nothing is saved online. */
import { DB_KEY } from './fake-firestore.js';

function mount() {
    const bar = document.createElement('div');
    bar.id = 'demo-banner';
    bar.dataset.demoBanner = 'true';
    bar.setAttribute('role', 'status');
    bar.style.cssText = 'position:fixed;bottom:0;left:0;right:0;z-index:99999;display:flex;gap:12px;align-items:center;justify-content:center;padding:6px 10px;background:#1f2937;color:#fff;font:14px system-ui,sans-serif';
    const text = document.createElement('span');
    text.textContent = 'Demo — nothing is saved online';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'demo-reset';
    btn.textContent = 'Reset demo';
    btn.addEventListener('click', () => {
        try { localStorage.removeItem(DB_KEY); } catch { /* ignore */ }
        location.reload();
    });
    bar.append(text, btn);
    document.body.appendChild(bar);
}
if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);
