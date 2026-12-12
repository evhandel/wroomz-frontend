import type { StintsByPilotsData } from '../raceEditor/components/Main/Main.types';
import type { SettingsData } from '../raceEditor/components/Settings/Settings.types';
import type { Team } from '../raceEditor/components/Teams/Teams.types';
import type { CommittedStints } from './projection';
import type { PublicationQueue } from './publicationQueue';
import { LIVE_TTL_MS } from './types';

export interface LiveSource {
    raceId: number;
    userId: number;
}

export type PublicationFailure = 'auth' | 'permission' | 'invalid' | 'expired';

export interface LiveDraft {
    version: 1;
    source: LiveSource;
    lastActivity: number;
    enabled: boolean;
    raceName: string;
    settings: Pick<SettingsData, 'maxStint' | 'kartHasFixedNumber'>;
    teams: Team[];
    stints: StintsByPilotsData;
    committed: CommittedStints;
    queue: PublicationQueue;
    failure?: PublicationFailure;
}

const readySources = new Set<string>();
const keyFor = ({ raceId, userId }: LiveSource) => `raceTrace.live.v1:${userId}:${raceId}`;
const isRecord = (value: unknown): value is Record<string, unknown> =>
    !!value && typeof value === 'object' && !Array.isArray(value);
const isOptionalString = (value: unknown) => value === undefined || typeof value === 'string';
const isCell = (cell: unknown) =>
    isRecord(cell) && isOptionalString(cell.pilot) && isOptionalString(cell.kart);
const isTeam = (team: unknown) =>
    isRecord(team) &&
    typeof team.name === 'string' &&
    isOptionalString(team.teamLabel) &&
    Array.isArray(team.pilots) &&
    team.pilots.every((pilot) => typeof pilot === 'string');
const isSnapshot = (value: unknown) =>
    value === null ||
    (isRecord(value) &&
        typeof value.raceName === 'string' &&
        value.timeZone === 'UTC' &&
        Array.isArray(value.teams) &&
        typeof value.kartHasFixedNumber === 'boolean' &&
        (value.maxStintMinutes === null || typeof value.maxStintMinutes === 'number'));
const isWrite = (value: unknown) =>
    value === null ||
    (isRecord(value) &&
        typeof value.operationId === 'string' &&
        typeof value.issuedAt === 'string' &&
        Number.isFinite(Date.parse(value.issuedAt)) &&
        isSnapshot(value.snapshot));

export function parseLiveDraft(raw: string, source: LiveSource, now: number): LiveDraft | null {
    try {
        const draft = JSON.parse(raw);
        if (
            !isRecord(draft) ||
            draft.version !== 1 ||
            !isRecord(draft.source) ||
            draft.source.userId !== source.userId ||
            draft.source.raceId !== source.raceId ||
            typeof draft.lastActivity !== 'number' ||
            !Number.isFinite(draft.lastActivity) ||
            Math.abs(now - draft.lastActivity) >= LIVE_TTL_MS ||
            typeof draft.enabled !== 'boolean' ||
            typeof draft.raceName !== 'string' ||
            !isRecord(draft.settings) ||
            !isOptionalString(draft.settings.maxStint) ||
            typeof draft.settings.kartHasFixedNumber !== 'boolean' ||
            !Array.isArray(draft.teams) ||
            !draft.teams.every(isTeam) ||
            !isRecord(draft.stints) ||
            !Object.values(draft.stints).every(
                (cells) =>
                    Array.isArray(cells) && cells.every((cell) => cell === null || isCell(cell))
            ) ||
            !isRecord(draft.committed) ||
            !Object.values(draft.committed).every(
                (cells) =>
                    isRecord(cells) &&
                    Object.values(cells).every(
                        (cell) =>
                            isRecord(cell) &&
                            isCell(cell) &&
                            (cell.capturedAt === null ||
                                (typeof cell.capturedAt === 'string' &&
                                    Number.isFinite(Date.parse(cell.capturedAt))))
                    )
            ) ||
            !isRecord(draft.queue) ||
            !isWrite(draft.queue.head) ||
            !isWrite(draft.queue.tail) ||
            ('acknowledged' in draft.queue && !isSnapshot(draft.queue.acknowledged)) ||
            (draft.failure !== undefined &&
                !['auth', 'permission', 'invalid', 'expired'].some(
                    (code) => code === draft.failure
                ))
        ) {
            return null;
        }
        return draft as unknown as LiveDraft;
    } catch {
        return null;
    }
}

export function readLiveDraft(source: LiveSource): LiveDraft | null {
    try {
        const key = keyFor(source);
        const navigation = performance.getEntriesByType?.('navigation')[0] as
            | PerformanceNavigationTiming
            | undefined;
        const reloadedHere =
            navigation?.type === 'reload' &&
            new URL(navigation.name).pathname === window.location.pathname;
        if (!reloadedHere && !readySources.has(key)) {
            sessionStorage.removeItem(key);
            return null;
        }

        const raw = sessionStorage.getItem(key);
        return raw ? parseLiveDraft(raw, source, Date.now()) : null;
    } catch {
        return null;
    }
}

export function writeLiveDraft(draft: LiveDraft) {
    const key = keyFor(draft.source);
    readySources.add(key);
    try {
        sessionStorage.setItem(key, JSON.stringify(draft));
        return true;
    } catch {
        return false;
    }
}
