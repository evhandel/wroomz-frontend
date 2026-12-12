export interface LiveStint {
    stintNumber: number;
    pilot: string;
    kart: string | null;
    capturedAt: string | null;
}

export interface LiveTeam {
    number: string;
    label: string;
    stints: LiveStint[];
}

export interface LiveSnapshot {
    raceName: string;
    timeZone: 'UTC';
    maxStintMinutes: number | null;
    kartHasFixedNumber: boolean;
    teams: LiveTeam[];
}

export interface LiveState {
    revision: string;
    serverNow: string;
    expiresAt: string | null;
    snapshot: LiveSnapshot | null;
}

export interface LiveWrite {
    operationId: string;
    issuedAt: string;
    snapshot: LiveSnapshot | null;
}

export interface LiveAck {
    operationId: string;
    revision: string;
    serverNow: string;
}

export const LIVE_TTL_MS = 6 * 60 * 60 * 1000;
