import type { LiveState } from './types';

export function compareRevisions(a: string, b: string) {
    if (a.length !== b.length) return a.length - b.length;
    return a === b ? 0 : a < b ? -1 : 1;
}

export function acceptLiveState(current: LiveState | null, incoming: LiveState) {
    if (current) {
        const order = compareRevisions(incoming.revision, current.revision);
        if (order < 0) return current;
        if (order === 0 && !current.snapshot && incoming.snapshot) return current;
    }
    return hideExpired(incoming, Date.parse(incoming.serverNow));
}

export function hideExpired(state: LiveState, now: number): LiveState {
    if (!state.expiresAt || Date.parse(state.expiresAt) > now) return state;
    return { ...state, snapshot: null, expiresAt: null };
}

const GREEN = '#22c55e';
const YELLOW = '#facc15';
const ORANGE = '#fb923c';
const RED = '#ef4444';

function mix(start: string, end: string, ratio: number) {
    const channels = [1, 3, 5].map((i) => {
        const from = parseInt(start.slice(i, i + 2), 16);
        const to = parseInt(end.slice(i, i + 2), 16);
        return Math.round(from + (to - from) * ratio)
            .toString(16)
            .padStart(2, '0');
    });
    return '#' + channels.join('');
}

export function stintColor(capturedAt: string | null, maxMinutes: number | null, now: number) {
    if (!capturedAt || maxMinutes === null || !Number.isFinite(maxMinutes) || maxMinutes <= 0) {
        return null;
    }
    const elapsed = now - Date.parse(capturedAt);
    if (!Number.isFinite(elapsed)) return null;
    const limit = maxMinutes * 60_000;
    const half = limit * 0.5;
    const eightyPercent = limit * 0.8;
    if (elapsed > limit) return RED;
    if (elapsed <= half) return GREEN;
    if (elapsed <= eightyPercent)
        return mix(GREEN, YELLOW, (elapsed - half) / (eightyPercent - half));
    return mix(YELLOW, ORANGE, (elapsed - eightyPercent) / (limit - eightyPercent));
}
