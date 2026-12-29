import { beforeEach, expect, it, vi } from 'vitest';
import { getDoc, updateDoc } from 'firebase/firestore';

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: { currentUser: { uid: 'golfer' } } }));
vi.mock('firebase/firestore', () => ({ doc: vi.fn(), getDoc: vi.fn(), updateDoc: vi.fn() }));

const field = id => document.getElementById(id);
const add = () => field('btn-add-strategy-period').click();
const name = () => field('strategy-name-custom');
const status = () => field('strategy-save-status').textContent;
const confirmed = { name: 'Original', start: '2000-01-01', end: null };

beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    getDoc.mockResolvedValue({ exists: () => true, data: () => ({ strategyPeriods: [confirmed] }) });
    document.body.innerHTML = `
        <select id="strategy-name-select"></select><input id="strategy-name-custom">
        <input id="strategy-start-date" value="2001-01-01"><button id="btn-add-strategy-period"></button>
        <div id="strategy-save-status"></div><div id="strategy-periods-list"></div>
        <div id="strategy-comparison"></div>`;
});

it('keeps a rejected edit out of the hint and the next save, and leaves the draft for retry', async () => {
    const { initStrategy, getActiveStrategy } = await import('../../src/strategy.js');
    updateDoc.mockRejectedValueOnce(new Error('fixture write refused')).mockResolvedValueOnce();
    initStrategy();
    field('strategy-name-select').value = 'Custom';
    name().value = 'Rejected';
    add();
    await vi.waitFor(() => expect(updateDoc).toHaveBeenCalledTimes(1));
    expect.soft((await getActiveStrategy()).name).toBe('Original');
    expect.soft(status()).toMatch(/try again/i);
    expect(name().value).toBe('Rejected');
    name().value = 'Successful';
    add();
    await vi.waitFor(() => expect(updateDoc).toHaveBeenCalledTimes(2));
    expect(updateDoc.mock.calls[1][1].strategyPeriods.map(p => p.name)).toEqual(['Original', 'Successful']);
    expect((await getActiveStrategy()).name).toBe('Successful');
});

it.each(['End today', 'Delete period Original'])('restores the confirmed row after a refused %s', async action => {
    const { initStrategy } = await import('../../src/strategy.js');
    updateDoc.mockResolvedValueOnce().mockRejectedValueOnce(new Error('refused')).mockResolvedValueOnce();
    initStrategy();
    field('strategy-name-select').value = 'Custom';
    name().value = 'Second';
    add();
    const buttons = () => [...document.querySelectorAll('#strategy-periods-list button')];
    await vi.waitFor(() => expect(buttons()).toHaveLength(4));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    try {
        buttons().find(button => (button.getAttribute('aria-label') || button.textContent) === action).click();
        await vi.waitFor(() => expect(updateDoc).toHaveBeenCalledTimes(2));
        expect.soft(status()).toMatch(/try again/i);
        name().value = 'Third';
        add();
        await vi.waitFor(() => expect(updateDoc).toHaveBeenCalledTimes(3));
        expect(updateDoc.mock.calls[2][1].strategyPeriods).toContainEqual(confirmed);
    } finally { confirm.mockRestore(); }
});

it('keeps the confirmed hint and prevents an overlapping write while acknowledgement is pending', async () => {
    const { initStrategy, getActiveStrategy } = await import('../../src/strategy.js');
    let acknowledge;
    updateDoc.mockReturnValue(new Promise(resolve => { acknowledge = resolve; }));
    initStrategy();
    field('strategy-name-select').value = 'Custom';
    name().value = 'Pending';
    add();
    add();
    await vi.waitFor(() => expect(updateDoc).toHaveBeenCalled());
    expect.soft(updateDoc).toHaveBeenCalledTimes(1);
    expect.soft((await getActiveStrategy()).name).toBe('Original');
    expect.soft(field('btn-add-strategy-period').disabled).toBe(true);
    acknowledge();
    await vi.waitFor(() => expect(field('btn-add-strategy-period').disabled).toBe(false));
    expect((await getActiveStrategy()).name).toBe('Pending');
});
