import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import apiClient from '../../../api/apiClient';
import { liveApi } from '../../../api/live';
import { setReauthFn } from '../../../context/ReauthContext';
import { createRaceEditorStore } from '../../raceEditor/store/raceEditorStore';
import { LiveClock } from '../clock';
import { startPublisher, type PublicationView } from '../publisher';
import { parseLiveDraft } from '../recovery';
import type { LiveWrite } from '../types';

const start = Date.parse('2026-12-03T09:00:00.000Z');
const source = { raceId: 10, userId: 20 };
const originalAdapter = apiClient.defaults.adapter;
const now = () => new Date().toISOString();
const draftKey = `raceTrace.live.v1:${source.userId}:${source.raceId}`;

function deferred() {
    let resolve: () => void = () => undefined;
    const promise = new Promise<void>((done) => {
        resolve = done;
    });
    return { promise, resolve };
}

async function flush(delay = 0) {
    jest.advanceTimersByTime(delay);
    for (let i = 0; i < 25; i++) await Promise.resolve();
}

function response(config: InternalAxiosRequestConfig, data: unknown, status = 200): AxiosResponse {
    return { data, config, status, statusText: String(status), headers: {} };
}

function harness() {
    const clock = new LiveClock();
    const store = createRaceEditorStore({
        captureLiveTime: () => clock.capture(),
        raceName: 'Winter race',
    });
    const onStatus = jest.fn<void, [PublicationView]>();
    const startSending = (
        recovered = parseLiveDraft(sessionStorage.getItem(draftKey) ?? '', source, Date.now())
    ) => startPublisher({ store, source, clock, recovered, onStatus });
    return { clock, store, onStatus, startSending };
}

beforeEach(() => {
    jest.useFakeTimers('modern');
    jest.setSystemTime(start);
    localStorage.setItem('authToken', 'ordinary-token');
    localStorage.setItem('authUser', JSON.stringify({ id: source.userId, token: 'original' }));
    jest.spyOn(liveApi, 'getState').mockImplementation(async () => ({
        serverNow: now(),
        revision: '0',
        expiresAt: null,
        snapshot: null,
    }));
});

afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    setReauthFn(null);
    localStorage.clear();
    sessionStorage.clear();
    jest.restoreAllMocks();
    jest.useRealTimers();
});

it('resumes the original write after reload and only sends the latest queued update', async () => {
    const { store, startSending } = harness();
    const first = startSending();
    const attempts: LiveWrite[] = [];
    const send = jest.spyOn(liveApi, 'write').mockImplementation((_raceId, _userId, operation) => {
        attempts.push(operation);
        if (attempts.length === 1) return Promise.reject(new Error('lost response'));
        return Promise.resolve({
            operationId: operation.operationId,
            revision: '1',
            serverNow: now(),
        });
    });

    store.getState().setLiveMode(true);
    await flush();
    expect(send).toHaveBeenCalledTimes(1);
    store.getState().setLiveRaceName('Updated');
    store.getState().setLiveRaceName('Last updated');
    store.getState().setLiveMode(false);
    const persisted = parseLiveDraft(sessionStorage.getItem(draftKey) ?? '', source, Date.now());
    expect(persisted?.queue.head).toEqual(attempts[0]);
    expect(persisted?.queue.tail?.snapshot).toBeNull();

    first.stop();
    const reloaded = startSending();
    try {
        await flush();
        expect(attempts[1]).toEqual(attempts[0]);
        await flush(1);
        expect(attempts).toHaveLength(3);
        expect(attempts[2].snapshot).toBeNull();
        expect(attempts[2].operationId).not.toBe(attempts[0].operationId);
        const settled = parseLiveDraft(sessionStorage.getItem(draftKey) ?? '', source, Date.now());
        expect(settled?.queue).toEqual({ acknowledged: null, head: null, tail: null });
    } finally {
        reloaded.stop();
    }
});

it('uses ACK server time when reauthentication takes several minutes', async () => {
    const { clock, store, startSending } = harness();
    const reauth = deferred();
    const requestedReauth = jest.fn(() => reauth.promise);
    setReauthFn(requestedReauth);
    const sent: Array<{ operation: LiveWrite; token: unknown }> = [];
    apiClient.defaults.adapter = async (config) => {
        const operation: LiveWrite = JSON.parse(config.data);
        const token = config.headers.get('Authorization');
        sent.push({ operation, token });
        if (token === 'Bearer original') {
            throw new AxiosError(
                'Expired token',
                undefined,
                config,
                undefined,
                response(config, {}, 401)
            );
        }
        return response(config, {
            operationId: operation.operationId,
            revision: '1',
            serverNow: now(),
        });
    };

    store.getState().setTeams([{ name: '1', pilots: ['Chen'] }]);
    const publisher = startSending();
    try {
        store.getState().setLiveMode(true);
        await flush();
        expect(requestedReauth).toHaveBeenCalledTimes(1);
        await flush(180_000);
        localStorage.setItem('authUser', JSON.stringify({ id: source.userId, token: 'renewed' }));
        reauth.resolve();
        await flush();

        expect(sent).toHaveLength(2);
        expect(sent[1]).toEqual({ operation: sent[0].operation, token: 'Bearer renewed' });
        expect(clock.capture()).toBe(now());
        const capturedAt = now();
        store.getState().updateStintCell('1', 1, { pilot: 'Chen', kart: '04' });
        await flush(1000);
        expect(sent).toHaveLength(2);
        const saved = parseLiveDraft(sessionStorage.getItem(draftKey) ?? '', source, Date.now());
        expect(saved?.committed['1'][1]).toEqual({ capturedAt });
        store.getState().finishStintCell('1', 1, true);
        await flush();
        expect(sent[2].operation.issuedAt).toBe(now());
        expect(sent[2].operation.snapshot?.teams[0].stints[0].capturedAt).toBe(capturedAt);
    } finally {
        publisher.stop();
    }
});

it('holds the same write when reauthentication changes to another user', async () => {
    const { store, onStatus, startSending } = harness();
    const reauth = deferred();
    setReauthFn(() => reauth.promise);
    const adapter = jest.fn(async (config: InternalAxiosRequestConfig) => {
        throw new AxiosError(
            'Expired token',
            undefined,
            config,
            undefined,
            response(config, {}, 401)
        );
    });
    apiClient.defaults.adapter = adapter;

    const publisher = startSending();
    try {
        store.getState().setLiveMode(true);
        await flush();
        expect(adapter).toHaveBeenCalledTimes(1);
        localStorage.setItem('authUser', JSON.stringify({ id: 999, token: 'other' }));
        reauth.resolve();
        await flush();
        expect(adapter).toHaveBeenCalledTimes(1);
        expect(onStatus).toHaveBeenLastCalledWith(
            expect.objectContaining({ message: 'Sign in to resume publication.' })
        );
        const saved = parseLiveDraft(sessionStorage.getItem(draftKey) ?? '', source, Date.now());
        expect(saved?.queue.head?.snapshot?.raceName).toBe('Winter race');
    } finally {
        publisher.stop();
    }
});

it('drops an expired head and sends the still-pending hide without changing its identity', async () => {
    const { store, startSending, onStatus } = harness();
    const expired = deferred();
    const sent: LiveWrite[] = [];
    apiClient.defaults.adapter = async (config) => {
        const operation: LiveWrite = JSON.parse(config.data);
        sent.push(operation);
        if (sent.length === 1) {
            await expired.promise;
            throw new AxiosError(
                'Expired write',
                undefined,
                config,
                undefined,
                response(config, {}, 410)
            );
        }
        return response(config, {
            operationId: operation.operationId,
            revision: '1',
            serverNow: now(),
        });
    };
    const publisher = startSending();
    try {
        store.getState().setLiveMode(true);
        await flush();
        store.getState().setLiveMode(false);
        const saved = parseLiveDraft(sessionStorage.getItem(draftKey) ?? '', source, Date.now());
        expired.resolve();
        await flush();
        expect(onStatus).toHaveBeenCalledWith(
            expect.objectContaining({ message: 'A queued live update expired.' })
        );
        await flush(1);
        expect(sent).toHaveLength(2);
        expect(sent[1]).toEqual(saved?.queue.tail);
        expect(sent[1].snapshot).toBeNull();
        expect(onStatus).toHaveBeenLastCalledWith(expect.objectContaining({ message: 'Hidden' }));
    } finally {
        publisher.stop();
    }
});
