import { isAxiosError } from 'axios';
import type { StoreApi } from 'zustand';
import { AuthUserChangedError } from '../../api/apiClient';
import { liveApi } from '../../api/live';
import type { RaceEditorStoreState } from '../raceEditor/store/raceEditorStore';
import { LiveClock } from './clock';
import { buildLiveSnapshot } from './projection';
import {
    confirmIntent,
    emptyQueue,
    promoteIntent,
    queueIntent,
    sameSnapshot,
} from './publicationQueue';
import {
    type LiveDraft,
    type LiveSource,
    type PublicationFailure,
    writeLiveDraft,
} from './recovery';

export interface PublicationView {
    message: string;
    retryable: boolean;
    storageFailed: boolean;
}

interface PublisherOptions {
    store: StoreApi<RaceEditorStoreState>;
    source: LiveSource;
    recovered: LiveDraft | null;
    clock: LiveClock;
    onStatus: (status: PublicationView) => void;
}

const failureMessages: Record<PublicationFailure, string> = {
    auth: 'Sign in to resume publication.',
    permission: 'Publication denied. Check access to this race.',
    invalid: 'Live update rejected. Check the race name, values and clock.',
    expired: 'A queued live update expired.',
};

const snapshotOf = (state: RaceEditorStoreState) =>
    buildLiveSnapshot(state.liveRaceName, state.settingsData, state.teams, state.liveCommitted);
const liveSettingsOf = (state: RaceEditorStoreState) => ({
    maxStint: state.settingsData.maxStint,
    kartHasFixedNumber: state.settingsData.kartHasFixedNumber ?? true,
});

export function startPublisher({ store, source, recovered, clock, onStatus }: PublisherOptions) {
    let draft = recovered;
    let storageFailed = false;
    let pending = false;
    let retrying = false;
    let attempts = 0;
    let timer: number | undefined;
    let status: PublicationView | undefined;
    const abort = new AbortController();

    const updateStatus = () => {
        const queued = draft?.queue.tail ?? draft?.queue.head;
        const failure = draft?.failure;
        let message = '';
        if (failure) message = failureMessages[failure];
        else if (queued) {
            message =
                retrying || !navigator.onLine
                    ? 'Connection interrupted. Live update queued.'
                    : queued.snapshot === null
                      ? 'Hiding…'
                      : 'Publishing…';
        } else if (draft?.queue.acknowledged !== undefined) {
            message = draft.queue.acknowledged ? 'Published' : 'Hidden';
        }
        const retryable = failure === 'auth' || retrying;
        if (
            status?.message !== message ||
            status.retryable !== retryable ||
            status.storageFailed !== storageFailed
        ) {
            status = { message, retryable, storageFailed };
            onStatus(status);
        }
    };

    const persist = () => {
        if (draft) storageFailed = !writeLiveDraft(draft);
        updateStatus();
    };

    const syncClock = async () => {
        const started = performance.now();
        try {
            const response = await liveApi.getState(abort.signal);
            if (!abort.signal.aborted) clock.sync(response.serverNow, performance.now() - started);
        } catch {
            // The editor and existing anchored clock keep working while the live service is down.
        }
    };

    const schedule = (delay: number) => {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => {
            void sendNext();
        }, delay);
    };

    const sendNext = async () => {
        if (
            !draft ||
            abort.signal.aborted ||
            pending ||
            draft.failure === 'auth' ||
            draft.failure === 'permission' ||
            (!draft.queue.head && !draft.queue.tail)
        )
            return;
        if (!navigator.onLine) {
            retrying = true;
            updateStatus();
            return;
        }

        draft = { ...draft, queue: promoteIntent(draft.queue), failure: undefined };
        const head = draft.queue.head;
        if (!head) return;
        pending = true;
        retrying = false;
        persist();
        try {
            const ack = await liveApi.write(source.raceId, source.userId, head, abort.signal);
            if (abort.signal.aborted) return;
            if (ack.operationId !== head.operationId)
                throw new Error('Unexpected live acknowledgement');
            clock.sync(ack.serverNow);
            draft = { ...draft, queue: confirmIntent(draft.queue, ack.operationId) };
            attempts = 0;
        } catch (error) {
            if (abort.signal.aborted) return;
            const status = isAxiosError(error) ? error.response?.status : undefined;
            if (status === 401 || error instanceof AuthUserChangedError) {
                draft = { ...draft, failure: 'auth' };
            } else if (status === 403 || status === 404) {
                draft = { ...draft, failure: 'permission' };
            } else if (status === 410) {
                draft = { ...draft, failure: 'expired', queue: { ...draft.queue, head: null } };
                attempts = 0;
            } else if (status && status >= 400 && status < 500 && status !== 429) {
                draft = { ...draft, failure: 'invalid', queue: { ...draft.queue, head: null } };
                attempts = 0;
            } else {
                retrying = true;
                const delay = Math.min(30_000, 1000 * Math.pow(2, attempts++));
                schedule(delay * (0.85 + Math.random() * 0.15));
            }
        } finally {
            pending = false;
            if (!abort.signal.aborted) {
                persist();
                if (
                    !retrying &&
                    draft.queue.tail &&
                    draft.failure !== 'auth' &&
                    draft.failure !== 'permission'
                ) {
                    schedule(0);
                }
            }
        }
    };

    const unsubscribe = store.subscribe((state, previous) => {
        if (!draft && !state.liveMode) return;
        const enabledChanged = state.liveMode !== previous.liveMode;
        const changes = {
            name: state.liveRaceName !== previous.liveRaceName,
            max: state.settingsData.maxStint !== previous.settingsData.maxStint,
            karts:
                (state.settingsData.kartHasFixedNumber ?? true) !==
                (previous.settingsData.kartHasFixedNumber ?? true),
            teams: state.teams !== previous.teams,
            committed: state.liveCommitted !== previous.liveCommitted,
            draftCells: state.stintsByPilots !== previous.stintsByPilots,
        };
        if (!enabledChanged && !Object.values(changes).some(Boolean)) return;
        const oldQueue = draft?.queue ?? emptyQueue;
        let queue = oldQueue;
        let failure = draft?.failure;
        const relevant =
            changes.name || changes.max || changes.karts || changes.teams || changes.committed;
        if (enabledChanged || (state.liveMode && relevant)) {
            const snapshot = state.liveMode ? snapshotOf(state) : null;
            if (enabledChanged || !sameSnapshot(snapshot, snapshotOf(previous))) {
                queue = queueIntent(queue, snapshot, clock.capture() ?? new Date().toISOString());
                if (queue !== oldQueue && (failure === 'invalid' || failure === 'expired')) {
                    failure = undefined;
                }
            }
        }

        draft = {
            version: 1,
            source,
            lastActivity: Date.now(),
            enabled: state.liveMode,
            raceName: state.liveRaceName,
            settings: liveSettingsOf(state),
            teams: state.teams,
            stints: state.stintsByPilots,
            committed: state.liveCommitted,
            queue,
            failure,
        };
        persist();
        if (queue !== oldQueue && !retrying) {
            const textOnly =
                !enabledChanged && !changes.karts && !changes.teams && !changes.committed;
            schedule(textOnly ? 350 : 0);
        }
    });

    const retry = () => {
        if (draft?.failure === 'auth') draft = { ...draft, failure: undefined };
        attempts = 0;
        retrying = false;
        schedule(0);
    };
    const onOnline = () => {
        void syncClock();
        if (draft?.failure !== 'auth') retry();
    };
    const onWake = () => {
        if (document.visibilityState !== 'hidden') void syncClock();
    };
    const onOffline = () => updateStatus();

    void syncClock();
    if (draft?.queue.head || draft?.queue.tail) schedule(0);
    updateStatus();
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('pageshow', onWake);
    document.addEventListener('visibilitychange', onWake);

    return {
        retry,
        stop() {
            abort.abort();
            unsubscribe();
            window.clearTimeout(timer);
            window.removeEventListener('online', onOnline);
            window.removeEventListener('offline', onOffline);
            window.removeEventListener('pageshow', onWake);
            document.removeEventListener('visibilitychange', onWake);
        },
    };
}
