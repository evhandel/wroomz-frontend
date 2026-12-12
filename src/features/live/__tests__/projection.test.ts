import type { RaceResponse } from '@evhandel/wroomz-types';
import { buildLiveSnapshot } from '../projection';
import { emptyQueue } from '../publicationQueue';
import { parseLiveDraft, type LiveDraft } from '../recovery';
import { createRaceEditorStore } from '../../raceEditor/store/raceEditorStore';

const originalTime = '2026-12-03T09:32:00.000Z';
const replacementTime = '2026-12-03T10:30:00.000Z';
const savedRace: RaceResponse = {
    id: 53,
    ownerId: 19,
    name: 'Saved race',
    organizer: 'wroomz',
    isPublished: false,
    teamsAndPilots: null,
    settings: null,
    penalties: null,
    results: null,
    lapsNotDelimiters: null,
    stintByPilots: null,
    rawData: null,
    calculatedData: null,
    teamName: null,
    logoKey: null,
    createdAt: originalTime,
    updatedAt: originalTime,
};

afterEach(() => localStorage.clear());

it('projects only the starting lineup and committed changeovers', () => {
    const capture = jest.fn().mockReturnValue(originalTime);
    const store = createRaceEditorStore({ captureLiveTime: capture });
    const editor = store.getState();
    editor.setTeams([
        { name: '01', teamLabel: ' Falcon ', pilots: ['María Oliveira', 'Chen'] },
        { name: '02', pilots: ['Kim'] },
    ]);
    editor.setSettingsData({ maxStint: '30', kartHasFixedNumber: true });
    editor.updateStintCell('01', 0, { pilot: 'María Oliveira', kart: '09' });
    editor.updateStintCell('01', 1, { pilot: 'Chen', kart: '06' });
    editor.setLiveMode(true);

    const snapshot = () => {
        const state = store.getState();
        return buildLiveSnapshot(
            ' Winter race ',
            state.settingsData,
            state.teams,
            state.liveCommitted
        );
    };

    expect(snapshot()).toEqual({
        raceName: 'Winter race',
        timeZone: 'UTC',
        maxStintMinutes: 30,
        kartHasFixedNumber: true,
        teams: [
            {
                number: '01',
                label: 'Falcon',
                stints: [{ stintNumber: 1, pilot: 'María Oliveira', kart: '09', capturedAt: null }],
            },
            { number: '02', label: '', stints: [] },
        ],
    });
    editor.finishStintCell('01', 1, false);
    editor.updateStintCell('01', 2, { pilot: 'Chen' });
    expect(capture).not.toHaveBeenCalled();

    editor.updateStintCell('01', 2, { kart: '1' });
    editor.setSettingsData({ maxStint: '35', kartHasFixedNumber: true });
    expect(snapshot().teams[0].stints).toHaveLength(1);
    expect(capture).toHaveBeenCalledTimes(1);

    capture.mockReturnValue(replacementTime);
    editor.updateStintCell('01', 2, { kart: '12' });
    editor.finishStintCell('01', 2, true);
    expect(snapshot().teams[0].stints[1]).toEqual({
        stintNumber: 3,
        pilot: 'Chen',
        kart: '12',
        capturedAt: originalTime,
    });

    editor.updateStintCell('01', 2, { kart: '' });
    expect(snapshot().teams[0].stints[1].kart).toBe('12');
    editor.finishStintCell('01', 2, true);
    expect(snapshot().teams[0].stints).toHaveLength(1);
    editor.updateStintCell('01', 2, { pilot: 'María Oliveira', kart: '13' });
    editor.finishStintCell('01', 2, true);
    expect(snapshot().teams[0].stints[1]).toMatchObject({
        pilot: 'María Oliveira',
        kart: '13',
        capturedAt: originalTime,
    });

    editor.clearStintCell('01', 2);
    expect(snapshot().teams[0].stints).toHaveLength(1);
    editor.updateStintCell('01', 2, { pilot: 'María Oliveira', kart: '13' });
    editor.finishStintCell('01', 2, false);
    expect(snapshot().teams[0].stints[1].capturedAt).toBe(replacementTime);
    expect(capture).toHaveBeenCalledTimes(2);
    editor.setTeams([]);
    expect(snapshot().teams).toEqual([]);
});

it('accepts pilot-only stints with kart numbers off and preserves unknown times', () => {
    const capture = jest.fn().mockReturnValue(null);
    const store = createRaceEditorStore({ captureLiveTime: capture });
    const editor = store.getState();
    editor.setTeams([{ name: '3', pilots: ['Kim'] }]);
    editor.setSettingsData({ maxStint: 'invalid', kartHasFixedNumber: true });
    editor.clearStintCell('3', 0);
    editor.setLiveMode(true);
    editor.updateStintCell('3', 0, { pilot: 'Kim' });
    editor.finishStintCell('3', 0, true);
    editor.updateStintCell('3', 1, { pilot: 'Kim' });
    editor.finishStintCell('3', 1, true);
    expect(capture).not.toHaveBeenCalled();
    editor.setSettingsData({ maxStint: '0', kartHasFixedNumber: false });
    expect(store.getState().liveCommitted['3']?.[1]).toBeUndefined();

    editor.finishStintCell('3', 1, false);
    editor.updateStintCell('3', 1, { pilot: 'Kim Díaz' });
    expect(store.getState().liveCommitted['3']?.[1]).toEqual({ capturedAt: null });
    capture.mockReturnValue(originalTime);
    editor.finishStintCell('3', 1, true);
    const { settingsData, teams, liveCommitted } = store.getState();
    const snapshot = buildLiveSnapshot('Race', settingsData, teams, liveCommitted);
    expect(snapshot.maxStintMinutes).toBeNull();
    expect(snapshot.teams[0].stints).toEqual([
        { stintNumber: 1, pilot: 'Kim', kart: null, capturedAt: null },
        { stintNumber: 2, pilot: 'Kim Díaz', kart: null, capturedAt: null },
    ]);
    expect(capture).toHaveBeenCalledTimes(1);
});

it('keeps the pending capture through incomplete input and finalizes it after reload', () => {
    const capture = jest.fn().mockReturnValue(originalTime);
    const store = createRaceEditorStore({ initialRaceData: savedRace, captureLiveTime: capture });
    const editor = store.getState();
    editor.setTeams([{ name: '1', pilots: ['Chen'] }]);
    editor.setLiveMode(true);
    editor.updateStintCell('1', 1, { pilot: 'Chen', kart: '04' });
    editor.updateStintCell('1', 1, { kart: '' });
    editor.finishStintCell('1', 1, true);
    expect(store.getState().liveCommitted['1'][1]).toEqual({ capturedAt: originalTime });

    capture.mockReturnValue(replacementTime);
    editor.updateStintCell('1', 1, { kart: '05' });
    const { liveCommitted, stintsByPilots, teams } = store.getState();
    const source = { raceId: savedRace.id, userId: savedRace.ownerId };
    const draft: LiveDraft = {
        version: 1,
        source,
        lastActivity: Date.parse(originalTime),
        enabled: true,
        raceName: savedRace.name,
        settings: { kartHasFixedNumber: true },
        teams,
        stints: stintsByPilots,
        committed: liveCommitted,
        queue: emptyQueue,
    };
    const restored = createRaceEditorStore({
        initialRaceData: savedRace,
        captureLiveTime: capture,
        liveDraft: parseLiveDraft(JSON.stringify(draft), source, Date.parse(originalTime)),
    });
    restored.getState().finishStintCell('1', 1, false);
    expect(restored.getState().liveCommitted['1'][1]).toEqual({
        pilot: 'Chen',
        kart: '05',
        capturedAt: originalTime,
    });
    expect(capture).toHaveBeenCalledTimes(1);
});

it('starts a saved race with its own fields even when the old global draft was active', () => {
    localStorage.setItem('liveMode', 'true');
    localStorage.setItem('teams', JSON.stringify([{ name: '1', pilots: ['Unrelated'] }]));
    localStorage.setItem(
        'stintsByPilots',
        JSON.stringify({ '1': [{ pilot: 'Unrelated', kart: '9' }] })
    );
    const store = createRaceEditorStore({ initialRaceData: savedRace });
    expect(store.getState().liveMode).toBe(false);
    expect(store.getState().teams).toEqual([]);
    expect(store.getState().stintsByPilots).toEqual({});
});
