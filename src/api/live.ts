import axios from 'axios';
import apiClient, { type AuthenticatedRequestConfig } from './apiClient';
import type { LiveAck, LiveState, LiveWrite } from '../features/live/types';

const baseURL = apiClient.defaults.baseURL;
const publicClient = axios.create({ baseURL, timeout: apiClient.defaults.timeout });

export function liveSocketUrl() {
    return new URL(baseURL ?? '/api', window.location.origin).origin + '/live';
}

export const liveApi = {
    getState: (signal?: AbortSignal) =>
        publicClient.get<LiveState>('/public/live', { signal }).then(({ data }) => data),

    write: (raceId: number, userId: number, operation: LiveWrite, signal: AbortSignal) => {
        const config: AuthenticatedRequestConfig = { expectedUserId: userId, signal };
        return apiClient
            .put<LiveAck>(`/races/${raceId}/live`, operation, config)
            .then(({ data }) => data);
    },
};
