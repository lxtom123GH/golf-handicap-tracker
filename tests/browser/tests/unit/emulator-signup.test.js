// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const email = 'Player+West@example.test';
const request = vi.fn();
let helpers;

beforeEach(async () => {
    // Each test starts with an empty readiness cache. Only the two probes succeed by default.
    vi.resetModules();
    vi.stubGlobal('fetch', request.mockReset().mockImplementation(async url => {
        const path = new URL(url).pathname;
        if (path === '/' || path.endsWith('/config')) return new Response();
        throw new Error(`Unexpected request to ${path}`);
    }));
    helpers = await import('../../../e2e/helpers/emulator.js');
});
afterEach(() => vi.unstubAllGlobals());

it('shares both readiness probes across concurrent callers and reuses a successful check', async () => {
    await Promise.all([helpers.waitForEmulators(), helpers.waitForEmulators()]);
    await helpers.waitForEmulators();
    expect(request.mock.calls.map(([url]) => new URL(url).pathname).sort()).toEqual([
        '/', `/emulator/v1/projects/${helpers.PROJECT_ID}/config`,
    ]);
});

it('waits for a recovering emulator before writing a single lowercased invite', async () => {
    request.mockRejectedValueOnce(new Error('starting')).mockResolvedValueOnce(new Response(null, { status: 503 }))
        .mockResolvedValue(new Response());
    await helpers.seedPreapprovedEmail(email);
    const writes = request.mock.calls.filter(([, options]) => options.method === 'PATCH');
    expect(writes).toHaveLength(1);
    expect(writes[0][0]).toMatch(/\/preapproved_emails\/player%2Bwest%40example.test$/);
    expect(request).toHaveBeenCalledTimes(5);
    expect(request.mock.calls.at(-1)).toBe(writes[0]);
});

async function mockVerification(updatedUser) {
    await helpers.waitForEmulators();
    request.mockClear()
        .mockResolvedValueOnce(Response.json({ users: [{ localId: 'player' }] }))
        .mockResolvedValueOnce(Response.json({ oobCodes: [
            { requestType: 'PASSWORD_RESET', email, oobCode: 'reset' },
            { requestType: 'VERIFY_EMAIL', email: 'other@example.test', oobCode: 'other' },
            { requestType: 'VERIFY_EMAIL', email: email.toLowerCase(), oobCode: 'matching' },
        ] }))
        .mockResolvedValueOnce(Response.json(updatedUser));
}

it('applies only the matching signup code even when the email case differs', async () => {
    await mockVerification({ localId: 'player', emailVerified: true });
    await expect(helpers.verifyEmulatorEmail(email)).resolves.toBe('player');
    const [[lookup, query], [codes], [update, action]] = request.mock.calls;
    expect(lookup).toContain('/accounts:lookup?');
    expect(JSON.parse(query.body)).toEqual({ email: [email] });
    expect(codes).toMatch(/\/oobCodes$/);
    expect(update).toContain('/accounts:update?');
    expect(JSON.parse(action.body)).toEqual({ localId: 'player', oobCode: 'matching' });
});

it.each([
    [{ localId: 'other', emailVerified: true }, /different signup account/],
    [{ localId: 'player', emailVerified: false }, /did not confirm/],
])('rejects an inconsistent verification response %j', async (user, message) => {
    await mockVerification(user);
    await expect(helpers.verifyEmulatorEmail(email)).rejects.toThrow(message);
});

it('stops before requesting a code if the signup cannot be found', async () => {
    await helpers.waitForEmulators();
    request.mockClear().mockResolvedValueOnce(Response.json({ users: [] }));
    await expect(helpers.verifyEmulatorEmail(email)).rejects.toThrow(/no account/);
    expect(request).toHaveBeenCalledTimes(1);
});

it('seeds new and existing demo personas with distinct approval and role flags', async () => {
    await helpers.waitForEmulators();
    const roles = {};
    const verified = new Set();
    const personas = helpers.UX_HARNESS_PERSONAS;
    request.mockImplementation(async (url, options) => {
        const body = JSON.parse(options.body);
        const key = Object.keys(personas).find(k => personas[k].email === body.email);
        if (url.includes('/accounts:signUp?')) {
            if (key === 'pending') return Response.json({ error: { message: 'EMAIL_EXISTS' } }, { status: 400 });
            return Response.json({ localId: key });
        }
        if (url.includes('/accounts:signInWithPassword?')) {
            expect(key).toBe('pending');
            return Response.json({ localId: 'existing' });
        }
        if (url.includes('/accounts:update?')) {
            expect(body.emailVerified).toBe(true);
            verified.add(body.localId);
            return Response.json({});
        }
        const { uid, isApproved, isCoach, isAdmin } = body.fields;
        expect(verified.has(uid.stringValue)).toBe(true);
        expect(new URL(url).pathname).toMatch(`/documents/users/${uid.stringValue}`);
        roles[uid.stringValue] = {
            approved: isApproved.booleanValue, coach: isCoach.booleanValue, admin: isAdmin.booleanValue,
        };
        return Response.json({});
    });
    await helpers.seedUxHarnessFixtures();
    expect(roles).toEqual({
        player: { approved: true, coach: false, admin: false },
        existing: { approved: false, coach: false, admin: false },
        coach: { approved: true, coach: true, admin: false },
        admin: { approved: true, coach: false, admin: true },
    });
});

it('stops seeding on a signup failure other than an existing account', async () => {
    await helpers.waitForEmulators();
    request.mockClear().mockResolvedValueOnce(Response.json({ error: { message: 'UNAVAILABLE' } }, { status: 503 }));
    await expect(helpers.seedUxHarnessFixtures()).rejects.toThrow(/503/);
    expect(request).toHaveBeenCalledTimes(1);
});
