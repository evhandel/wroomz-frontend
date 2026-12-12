import { v4 as uuid } from 'uuid';
import type { LiveSnapshot, LiveWrite } from './types';

export interface PublicationQueue {
    head: LiveWrite | null;
    tail: LiveWrite | null;
    acknowledged?: LiveSnapshot | null;
}

export const emptyQueue: PublicationQueue = { head: null, tail: null };

export function sameSnapshot(
    a: LiveSnapshot | null | undefined,
    b: LiveSnapshot | null | undefined
) {
    return JSON.stringify(a) === JSON.stringify(b);
}

export function queueIntent(
    queue: PublicationQueue,
    snapshot: LiveSnapshot | null,
    issuedAt: string
): PublicationQueue {
    if (queue.tail && sameSnapshot(queue.tail.snapshot, snapshot)) return queue;
    const preceding = queue.head ? queue.head.snapshot : queue.acknowledged;
    if (sameSnapshot(preceding, snapshot)) return queue.tail ? { ...queue, tail: null } : queue;
    return { ...queue, tail: { operationId: uuid(), issuedAt, snapshot } };
}

export function promoteIntent(queue: PublicationQueue): PublicationQueue {
    if (queue.head || !queue.tail) return queue;
    return { ...queue, head: queue.tail, tail: null };
}

export function confirmIntent(queue: PublicationQueue, operationId: string): PublicationQueue {
    if (queue.head?.operationId !== operationId) return queue;
    return { ...queue, acknowledged: queue.head.snapshot, head: null };
}
