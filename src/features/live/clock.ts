interface ClockReading {
    sample: number;
    server: number;
    monotonic: number;
    wall: number;
}

export class LiveClock {
    private reading?: ClockReading;

    sync(serverNow: string, roundTrip = 0) {
        const sample = Date.parse(serverNow);
        if (Number.isFinite(sample) && sample > (this.reading?.sample ?? -Infinity)) {
            const latency = Math.min(5000, Math.max(0, roundTrip / 2));
            const server = Math.max(sample + latency, this.now() ?? -Infinity);
            this.reading = { sample, server, monotonic: performance.now(), wall: Date.now() };
        }
    }

    now(includeSleep = false): number | null {
        if (!this.reading) return null;
        const { server, monotonic, wall } = this.reading;
        // The wall delta covers system sleep on browsers whose monotonic clock pauses.
        return (
            server +
            Math.max(0, performance.now() - monotonic, includeSleep ? Date.now() - wall : 0)
        );
    }

    capture(): string | null {
        if (!this.reading) return null;
        const wallElapsed = Date.now() - this.reading.wall;
        const monotonicElapsed = performance.now() - this.reading.monotonic;
        if (Math.abs(wallElapsed - monotonicElapsed) > 60_000) return null;
        const now = this.now();
        return now === null ? null : new Date(now).toISOString();
    }
}
