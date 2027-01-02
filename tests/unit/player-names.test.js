import { beforeEach, expect, it, vi } from 'vitest';
import { getDocs } from 'firebase/firestore';
import { initSocialFeed } from '../../src/social.js';
import { AppState } from '../../src/state.js';

vi.mock('../../src/firebase-config.js', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
    collection: vi.fn(), query: vi.fn(), where: vi.fn(), orderBy: vi.fn(), limit: vi.fn(),
    getDocs: vi.fn(),
}));

beforeEach(() => {
    AppState.currentUser = { uid: 'me' };
    AppState.allUsersCache = null;
    document.body.innerHTML = `
        <input id="feed-search-input"><button id="btn-feed-search"></button>
        <div id="feed-search-results"></div>`;
});

it.each([
    ['Jose\u0301 Álvarez', 'JOSÉ'],
    ['José Álvarez', 'JOSE\u0301'],
    ['高橋 美咲', '美咲'],
])('finds %s without changing the displayed spelling', (displayName, query) => {
    AppState.allUsersCache = [{ uid: 'player', isApproved: true, displayName }];
    initSocialFeed();
    document.getElementById('feed-search-input').value = query;
    document.getElementById('btn-feed-search').click();
    expect(document.querySelector('#feed-search-results span')?.textContent).toBe(displayName);
});

it.each([
    ['𠮷田', '𠮷'],
    ['e\u0301lodie', 'É'],
    ['🏌🏽‍♀️ Ana', '🏌🏽‍♀️'],
    ['', '?'],
])('keeps the first full character of "%s" in the feed avatar', async (actorDisplayName, initial) => {
    document.body.innerHTML = '<div id="feed-activity-list"></div>';
    const docs = [{ data: () => ({ actorDisplayName, courseName: '太平洋' }) }];
    getDocs.mockResolvedValueOnce({ docs, forEach: fn => docs.forEach(fn), size: 1 });
    await window.refreshSocialFeed();
    const header = document.querySelector('#feed-activity-list > div > div');
    expect(header.firstElementChild.textContent.normalize()).toBe(initial);
    expect(header.querySelector('strong').textContent).toBe(actorDisplayName || 'Unknown');
});
