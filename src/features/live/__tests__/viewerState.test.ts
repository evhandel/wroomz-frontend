import { acceptLiveState, hideExpired, stintColor } from '../viewerState';
import { LiveClock } from '../clock';
import type { LiveState } from '../types';

const at = '2026-12-03T09:00:00.000Z';
const base = Date.parse(at);

it.each([
    [0, '#22c55e'],
    [15, '#22c55e'],
    [19.5, '#8ec93a'],
    [24, '#facc15'],
    [27, '#fbaf29'],
    [30, '#fb923c'],
    [30.001, '#ef4444'],
])('uses the specified indicator scale at %s minutes', (minutes, color) => {
    expect(stintColor(at, 30, base + minutes * 60_000)).toBe(color);
});

it('omits the indicator without a known capture and positive limit', () => {
    expect(stintColor(null, 30, base)).toBeNull();
    expect(stintColor('invalid', 30, base)).toBeNull();
    expect(stintColor(at, null, base)).toBeNull();
    expect(stintColor(at, 0, base)).toBeNull();
    expect(stintColor(at, -1, base)).toBeNull();
});

it('rejects delayed updates and never revives an expired revision', () => {
    const snapshot = {
        raceName: 'Fresh',
        timeZone: 'UTC' as const,
        teams: [],
        kartHasFixedNumber: true,
        maxStintMinutes: 30,
    };
    const state: LiveState = {
        revision: '1000000000000000000',
        serverNow: at,
        expiresAt: new Date(base + 3000).toISOString(),
        snapshot,
    };
    const older = { ...state, revision: '999999999999999999' };
    expect(acceptLiveState(state, older)).toBe(state);
    const expired = acceptLiveState(state, {
        ...state,
        serverNow: new Date(base + 3000).toISOString(),
    });
    expect(expired.snapshot).toBeNull();
    expect(hideExpired(state, base + 3000).snapshot).toBeNull();
    expect(acceptLiveState(expired, state)).toBe(expired);
    const newSnapshot = {
        ...state,
        revision: '1000000000000000001',
        expiresAt: new Date(base + 5000).toISOString(),
    };
    expect(acceptLiveState(expired, newSnapshot)).toBe(newSnapshot);
});

it('estimates elapsed time and recovers its anchor after the local wall clock jumps', () => {
    jest.useFakeTimers('modern');
    try {
        jest.setSystemTime(base);
        const clock = new LiveClock();
        expect(clock.capture()).toBeNull();
        clock.sync(at);
        jest.advanceTimersByTime(1000);
        expect(clock.capture()).toBe('2026-12-03T09:00:01.000Z');
        jest.setSystemTime(base + 2 * 60_000);
        expect(clock.now(true)).toBe(base + 2 * 60_000);
        expect(clock.capture()).toBeNull();
        clock.sync('2026-12-03T09:00:02.000Z');
        expect(clock.capture()).toBe('2026-12-03T09:00:02.000Z');
        clock.sync(at);
        expect(clock.capture()).toBe('2026-12-03T09:00:02.000Z');
    } finally {
        jest.useRealTimers();
    }
});
