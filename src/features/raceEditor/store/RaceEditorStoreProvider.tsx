import React, {
    createContext,
    useContext,
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
    ReactNode,
} from 'react';
import { useStore } from 'zustand';
import type { StoreApi } from 'zustand';
import type { RaceResponse } from '@evhandel/wroomz-types';
import { createRaceEditorStore, RaceEditorStoreState } from './raceEditorStore';
import { EditorSnapshot } from '../types';
import { LiveClock } from '../../live/clock';
import { startPublisher, type PublicationView } from '../../live/publisher';
import type { LiveDraft, LiveSource } from '../../live/recovery';

const RaceEditorStoreContext = createContext<StoreApi<RaceEditorStoreState> | null>(null);
const LivePublicationContext = createContext<
    PublicationView & {
        available: boolean;
        retry: () => void;
    }
>({
    available: false,
    message: '',
    retryable: false,
    storageFailed: false,
    retry: () => undefined,
});

interface RaceEditorProviderProps {
    children: ReactNode;
    initialRaceData?: RaceResponse;
    onCalculate?: (snapshot: EditorSnapshot) => void;
    raceName?: string;
    liveSource?: LiveSource;
    liveDraft?: LiveDraft | null;
}

export const RaceEditorProvider: React.FC<RaceEditorProviderProps> = ({
    children,
    initialRaceData,
    onCalculate,
    raceName = '',
    liveSource,
    liveDraft = null,
}) => {
    const [clock] = useState(() => new LiveClock());
    const [store] = useState(() =>
        createRaceEditorStore({
            initialRaceData,
            onCalculate,
            raceName,
            liveDraft,
            captureLiveTime: liveSource ? () => clock.capture() : undefined,
        })
    );
    const publisher = useRef<ReturnType<typeof startPublisher> | null>(null);
    const [status, setStatus] = useState<PublicationView>({
        message: '',
        retryable: false,
        storageFailed: false,
    });

    useLayoutEffect(() => {
        store.getState().setLiveRaceName(raceName);
    }, [store, raceName]);

    useEffect(() => {
        if (!liveSource) return;
        const active = startPublisher({
            store,
            source: liveSource,
            recovered: liveDraft,
            clock,
            onStatus: setStatus,
        });
        publisher.current = active;
        return () => {
            active.stop();
            publisher.current = null;
        };
    }, [clock, liveDraft, liveSource, store]);

    return (
        <RaceEditorStoreContext.Provider value={store}>
            <LivePublicationContext.Provider
                value={{
                    ...status,
                    available: Boolean(liveSource),
                    retry: () => publisher.current?.retry(),
                }}
            >
                {children}
            </LivePublicationContext.Provider>
        </RaceEditorStoreContext.Provider>
    );
};

export function useRaceEditorStore<T>(selector: (state: RaceEditorStoreState) => T): T {
    return useStore(useRaceEditorStoreApi(), selector);
}

export function useRaceEditorStoreApi() {
    const store = useContext(RaceEditorStoreContext);
    if (!store) {
        throw new Error('useRaceEditorStore must be used within a RaceEditorProvider');
    }
    return store;
}

export const useLivePublication = () => useContext(LivePublicationContext);
