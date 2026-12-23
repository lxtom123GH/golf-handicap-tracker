import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { deleteDoc, getDoc, getDocs, setDoc } from 'firebase/firestore';
import { AppState } from '../../state.js';
import { initSocialFeed } from '../../social.js';

vi.mock('../../firebase-config.js', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
    collection: (_, ...path) => path.join('/'),
    doc: (_, ...path) => path.join('/'),
    getDocs: vi.fn(), getDoc: vi.fn(), setDoc: vi.fn(), deleteDoc: vi.fn(),
}));

const find = selector => document.querySelector(selector);

beforeEach(() => {
    AppState.currentUser = { uid: 'me' };
    AppState.allUsersCache = null;
});

afterEach(() => {
    document.body.replaceChildren();
    vi.resetAllMocks();
});

it('filters cached profiles and lets a failed follow request be retried', async () => {
    document.body.innerHTML = `
        <input id="feed-search-input" value="  SAM ">
        <button id="btn-feed-search"></button><div id="feed-search-results"></div>`;
    const profile = (id, displayName, isApproved) => ({ id, data: () => ({ displayName, isApproved }) });
    getDocs.mockResolvedValue({ docs: [
        profile('me', 'Sam', true), profile('pending', 'Sam', false),
        profile('other', 'Lee', true), profile('target', 'Sam Taylor', true),
    ] });
    initSocialFeed();
    find('#btn-feed-search').click();
    await vi.waitFor(() => expect(document.querySelectorAll('.follow-btn')).toHaveLength(1));
    expect(find('.follow-btn').dataset.uid).toBe('target');
    find('#feed-search-input').value = 'taylor';
    find('#btn-feed-search').click();
    expect(getDocs).toHaveBeenCalledExactlyOnceWith('profiles');
    const button = find('.follow-btn');
    setDoc.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce();
    button.click();
    await vi.waitFor(() => expect(button.textContent).toContain('retry'));
    expect(button.disabled).toBe(false);
    button.click();
    await vi.waitFor(() => expect(button.disabled).toBe(true));
    expect(button.textContent).toBe('Requested');
    expect(setDoc).toHaveBeenCalledTimes(2);
    expect(setDoc).toHaveBeenLastCalledWith('users/target/followRequests/me', {
        requesterUid: 'me', requestedAt: expect.any(String),
    });
});

async function incomingRequest() {
    document.body.innerHTML = '<section id="feed-requests-section"><ul id="feed-requests-list"></ul></section>';
    getDocs.mockResolvedValueOnce({ empty: false, docs: [{ id: 'sam' }] })
        .mockResolvedValue({ empty: true, docs: [] });
    getDoc.mockResolvedValue({ exists: () => false });
    await window.refreshSocialFeed();
    expect(find('li span').textContent).toBe('sam');
}

it('leaves the request pending if acceptance fails, then removes it after a successful retry', async () => {
    await incomingRequest();
    setDoc.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce();
    const approve = find('.approve-follow-btn');
    approve.click();
    expect(approve.disabled).toBe(true);
    await vi.waitFor(() => expect(approve.disabled).toBe(false));
    expect(deleteDoc).not.toHaveBeenCalled();
    approve.click();
    await vi.waitFor(() => expect(find('#feed-requests-section').classList.contains('hidden')).toBe(true));
    expect(setDoc).toHaveBeenLastCalledWith('users/me/followers/sam', { acceptedAt: expect.any(String) });
    expect(deleteDoc).toHaveBeenCalledExactlyOnceWith('users/me/followRequests/sam');
});

it('declines without creating a follower', async () => {
    await incomingRequest();
    find('.decline-follow-btn').click();
    await vi.waitFor(() => expect(find('li')).toBeNull());
    expect(deleteDoc).toHaveBeenCalledExactlyOnceWith('users/me/followRequests/sam');
    expect(setDoc).not.toHaveBeenCalled();
});
