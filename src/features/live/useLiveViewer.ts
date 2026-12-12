import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { liveApi, liveSocketUrl } from '../../api/live';
import { LiveClock } from './clock';
import type { LiveState } from './types';
import { acceptLiveState, compareRevisions, hideExpired } from './viewerState';

interface Viewer {
    state: LiveState | null;
    now: number;
    connection: 'connecting' | 'reconnecting' | 'connected';
}

export function useLiveViewer() {
    const [view, setView] = useState<Viewer>({ state: null, now: 0, connection: 'connecting' });

    useEffect(() => {
        const clock = new LiveClock();
        const socket = io(liveSocketUrl(), {
            autoConnect: false,
            path: '/socket.io',
            transports: ['websocket'],
        });
        const abort = new AbortController();
        let state: LiveState | null = null;
        let connection: Viewer['connection'] = 'connecting';
        let expiryTimer: number | undefined;

        const refreshView = () => {
            const now = clock.now(true) ?? 0;
            setView({ state: state && hideExpired(state, now), connection, now });
        };

        const accept = (incoming: LiveState, roundTrip = 0) => {
            if (
                abort.signal.aborted ||
                (state && compareRevisions(incoming.revision, state.revision) < 0)
            )
                return;
            clock.sync(incoming.serverNow, roundTrip);
            state = acceptLiveState(state, incoming);
            window.clearTimeout(expiryTimer);
            if (state.expiresAt) {
                expiryTimer = window.setTimeout(
                    refreshView,
                    Math.max(0, Date.parse(state.expiresAt) - (clock.now(true) ?? 0))
                );
            }
            refreshView();
        };

        const receive = (incoming: LiveState) => accept(incoming);
        const getState = async () => {
            const started = performance.now();
            try {
                const incoming = await liveApi.getState(abort.signal);
                accept(incoming, performance.now() - started);
            } catch {
                if (!abort.signal.aborted && !socket.connected) {
                    connection = 'reconnecting';
                    refreshView();
                }
            }
        };

        const onConnect = () => {
            connection = 'connected';
            refreshView();
            void getState();
        };
        const onDisconnect = () => {
            connection = 'reconnecting';
            refreshView();
        };
        const onWake = () => {
            if (document.visibilityState === 'hidden') return;
            refreshView();
            void getState();
        };

        socket.on('live:state', receive);
        socket.on('connect', onConnect);
        socket.on('disconnect', onDisconnect);
        socket.on('connect_error', onDisconnect);
        socket.connect();
        void getState();

        const tick = window.setInterval(refreshView, 1000);
        document.addEventListener('visibilitychange', onWake);
        window.addEventListener('pageshow', onWake);
        window.addEventListener('online', onWake);
        return () => {
            abort.abort();
            socket.off('live:state', receive);
            socket.off('connect', onConnect);
            socket.off('disconnect', onDisconnect);
            socket.off('connect_error', onDisconnect);
            socket.disconnect();
            window.clearInterval(tick);
            window.clearTimeout(expiryTimer);
            document.removeEventListener('visibilitychange', onWake);
            window.removeEventListener('pageshow', onWake);
            window.removeEventListener('online', onWake);
        };
    }, []);

    return view;
}
