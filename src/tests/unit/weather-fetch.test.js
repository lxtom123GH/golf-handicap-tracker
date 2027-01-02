import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const current = {
    temperature_2m: 0, wind_speed_10m: 12, wind_direction_10m: 0, precipitation: 0.3,
};
const response = readings => ({ ok: true, json: async () => ({ current: readings }) });
let fetchCurrentWeather;

beforeEach(async () => {
    vi.resetModules(); // Each case starts with an empty weather cache.
    ({ fetchCurrentWeather } = await import('../../weather.js'));
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(current)));
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

it('reuses nearby conditions until 15 minutes after the original reading', async () => {
    const wx = await fetchCurrentWeather(-27.41234, 152.95678);
    expect(wx).toEqual({ tempC: 0, windKmh: 12, windFromDeg: 0, isRaining: true });
    const params = new URL(fetch.mock.calls[0][0]).searchParams;
    expect(params.get('latitude')).toBe('-27.4123');
    expect(params.get('longitude')).toBe('152.9568');
    expect(params.get('wind_speed_unit')).toBe('kmh');

    vi.advanceTimersByTime(899_999);
    expect(await fetchCurrentWeather(-27.41, 152.96)).toEqual(wx);
    expect(fetch).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    fetch.mockResolvedValueOnce(response({ ...current, temperature_2m: '15.5', precipitation: 0 }));
    expect(await fetchCurrentWeather(-27.41, 152.96)).toMatchObject({ tempC: 15.5, isRaining: false });
    expect(fetch).toHaveBeenCalledTimes(2);
});

it('keeps the original course cached when requests farther away fail', async () => {
    const original = await fetchCurrentWeather(-27.4, 153);
    fetch.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ ok: false });
    expect(await fetchCurrentWeather(-27.5, 153)).toBeNull();
    expect(await fetchCurrentWeather(-27.4, 153.1)).toBeNull();
    expect(await fetchCurrentWeather(-27.4, 153)).toEqual(original);
    expect(fetch).toHaveBeenCalledTimes(3);
});

it.each([
    ['temperature_2m', null],
    ['wind_speed_10m', ' '],
    ['wind_direction_10m', undefined],
    ['wind_speed_10m', 'unknown'],
])('hides unusable weather and retries without caching %s = %j', async (field, value) => {
    fetch.mockResolvedValueOnce(response({ ...current, [field]: value }));
    expect(await fetchCurrentWeather(-27.4, 153)).toBeNull();
    expect(await fetchCurrentWeather(-27.4, 153)).toMatchObject({ windKmh: 12 });
    expect(fetch).toHaveBeenCalledTimes(2);
});
