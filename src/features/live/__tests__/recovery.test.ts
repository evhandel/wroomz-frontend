import { parseLiveDraft, readLiveDraft, type LiveDraft } from '../recovery';
import { emptyQueue, promoteIntent, queueIntent, confirmIntent } from '../publicationQueue';
import { LIVE_TTL_MS, type LiveSnapshot } from '../types';

const at = new Date('2026-12-03T09:00:00.000Z');
const snapshot: LiveSnapshot = {
    raceName: 'Second name',
    timeZone: 'UTC',
    maxStintMinutes: 30,
    kartHasFixedNumber: true,
    teams: [],
};
const source = { raceId: 714, userId: 57 };
const draft: LiveDraft = {
    version: 1,
    source,
    enabled: true,
    lastActivity: at.getTime(),
    raceName: snapshot.raceName,
    settings: { maxStint: '30', kartHasFixedNumber: true },
    teams: [{ name: '1', pilots: ['Chen'] }],
    stints: { '1': [{}, { pilot: 'Chen', kart: '04' }] },
    committed: { '1': { 1: { pilot: 'Chen', kart: '04', capturedAt: at.toISOString() } } },
    queue: emptyQueue,
};

it('keeps the exact attempted write and only the newest unsent intention', () => {
    const first = promoteIntent(queueIntent(emptyQueue, snapshot, at.toISOString()));
    const intermediate = queueIntent(first, { ...snapshot, maxStintMinutes: 35 }, at.toISOString());
    const latest = queueIntent(intermediate, null, at.toISOString());
    const restored = parseLiveDraft(
        JSON.stringify({ ...draft, queue: latest }),
        source,
        at.getTime()
    );

    expect(restored?.queue.head).toEqual(first.head);
    expect(restored?.queue.tail?.snapshot).toBeNull();
    expect(promoteIntent(latest)).toBe(latest);
    expect(confirmIntent(latest, 'another operation')).toBe(latest);

    const acked = confirmIntent(latest, first.head?.operationId ?? '');
    const hiding = promoteIntent(acked);
    expect(hiding.head).toBe(latest.tail);
    expect(hiding.tail).toBeNull();
    expect(queueIntent(hiding, null, at.toISOString())).toBe(hiding);
});

it('restores cleared cells, metadata and captures for the same source only within six hours', () => {
    const raw = JSON.stringify(draft);
    expect(parseLiveDraft(raw, source, at.getTime())).toEqual(draft);
    expect(parseLiveDraft(raw, { ...source, userId: 2 }, at.getTime())).toBeNull();
    expect(parseLiveDraft(raw, { ...source, raceId: 2 }, at.getTime())).toBeNull();
    expect(parseLiveDraft(raw, source, at.getTime() + LIVE_TTL_MS)).toBeNull();
    expect(parseLiveDraft('{', source, at.getTime())).toBeNull();
    expect(
        parseLiveDraft(JSON.stringify({ ...draft, committed: { '1': null } }), source, at.getTime())
    ).toBeNull();
});

it('ignores a cloned tab draft and prevents its later reload from activating the copy', () => {
    const original = Object.getOwnPropertyDescriptor(performance, 'getEntriesByType');
    const pathname = window.location.pathname;
    const route = '/races/714/edit';
    const url = window.location.origin + route;
    window.history.replaceState(null, '', route);
    const navigation = jest.fn().mockReturnValue([{ type: 'navigate', name: url }]);
    Object.defineProperty(performance, 'getEntriesByType', {
        value: navigation,
        configurable: true,
    });
    try {
        sessionStorage.setItem(
            'raceTrace.live.v1:57:714',
            JSON.stringify({ ...draft, lastActivity: Date.now() })
        );
        expect(readLiveDraft(source)).toBeNull();
        navigation.mockReturnValue([{ type: 'reload', name: url }]);
        expect(readLiveDraft(source)).toBeNull();
    } finally {
        sessionStorage.clear();
        window.history.replaceState(null, '', pathname);
        if (original) Object.defineProperty(performance, 'getEntriesByType', original);
        else Reflect.deleteProperty(performance, 'getEntriesByType');
    }
});
