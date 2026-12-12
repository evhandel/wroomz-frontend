import type { StintsByPilotsData } from '../raceEditor/components/Main/Main.types';
import type { SettingsData } from '../raceEditor/components/Settings/Settings.types';
import type { Team } from '../raceEditor/components/Teams/Teams.types';
import type { LiveSnapshot, LiveStint } from './types';

export type EditorCell = StintsByPilotsData[string][number];
type CommittedCell = EditorCell & Pick<LiveStint, 'capturedAt'>;
export type CommittedStints = Record<string, Record<number, CommittedCell>>;

export function sameCell(a?: EditorCell, b?: EditorCell) {
    return (
        (a?.pilot?.trim() ?? '') === (b?.pilot?.trim() ?? '') &&
        (a?.kart?.trim() ?? '') === (b?.kart?.trim() ?? '')
    );
}

export function isComplete(cell: EditorCell | undefined, usesKarts: boolean) {
    return Boolean(cell?.pilot?.trim() && (!usesKarts || cell.kart?.trim()));
}

export function setCommittedCell(
    committed: CommittedStints,
    team: string,
    index: number,
    cell: CommittedCell | undefined
): CommittedStints {
    const previous = committed[team]?.[index];
    if (!cell && !previous) return committed;
    if (cell && previous && cell.capturedAt === previous.capturedAt && sameCell(previous, cell)) {
        return committed;
    }

    const stints = { ...committed[team] };
    if (cell) {
        stints[index] = cell;
    } else {
        delete stints[index];
    }
    return { ...committed, [team]: stints };
}

export function seedFirstStints(
    committed: CommittedStints,
    teams: Team[],
    draft: StintsByPilotsData
): CommittedStints {
    const next = { ...committed };
    for (const { name } of teams) {
        const cell = draft[name]?.[0];
        if (cell) next[name] = { ...next[name], 0: { ...cell, capturedAt: null } };
    }
    return next;
}

export function removeUnlistedTeams(committed: CommittedStints, teams: Team[]): CommittedStints {
    const allowed = new Set(teams.map(({ name }) => name));
    const stale = Object.keys(committed).filter((number) => !allowed.has(number));
    if (!stale.length) return committed;
    const next = { ...committed };
    stale.forEach((number) => delete next[number]);
    return next;
}

export function buildLiveSnapshot(
    raceName: string,
    settings: SettingsData,
    teams: Team[],
    committed: CommittedStints
): LiveSnapshot {
    const kartHasFixedNumber = settings.kartHasFixedNumber ?? true;
    const max = Number(settings.maxStint);
    return {
        raceName: raceName.trim(),
        timeZone: 'UTC',
        maxStintMinutes: Number.isFinite(max) && max > 0 ? max : null,
        kartHasFixedNumber,
        teams: teams.map((team) => {
            const stints: LiveStint[] = [];
            for (const [index, cell] of Object.entries(committed[team.name] ?? {})) {
                const pilot = cell.pilot?.trim();
                const kart = cell.kart?.trim();
                if (pilot && (!kartHasFixedNumber || kart)) {
                    stints.push({
                        stintNumber: Number(index) + 1,
                        pilot,
                        kart: kartHasFixedNumber ? (kart ?? null) : null,
                        capturedAt: cell.capturedAt,
                    });
                }
            }
            stints.sort((a, b) => a.stintNumber - b.stintNumber);
            return { number: team.name.trim(), label: team.teamLabel?.trim() ?? '', stints };
        }),
    };
}
