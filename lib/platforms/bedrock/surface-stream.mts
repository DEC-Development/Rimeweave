// Keep an emitter's replacement alive across a late script tick. Only identical
// short-period tiles can skip a renewal. Moving geometry uses the current pose.
interface Clock {
  readonly currentTick: number;
  runTimeout(callback: () => void, delay: number): number;
}
interface Lease {
  phase: number;
  due: number;
  steady: boolean;
}
interface SurfaceFrame {
  origin: string;
  leases: Map<string, Lease>;
}
export function createSurfaceStream(clock: Clock) {
  const surfaces = new Map<string, SurfaceFrame>();
  return function submit<T extends readonly unknown[]>(
    key: string,
    origin: string,
    tiles: readonly T[],
    interval: number,
    send: (tile: T, seconds: number) => void,
    valid: () => boolean,
  ) {
    const now = clock.currentTick;
    const last = surfaces.get(key);
    const previous = last?.origin === origin ? last.leases : undefined;
    const frame: SurfaceFrame = { origin, leases: new Map() };
    surfaces.set(key, frame);
    const split = interval >= 2 && tiles.length >= 32;
    const later: Array<[T, number]> = [];
    for (let i = 0; i < tiles.length; i++) {
      const tile = tiles[i];
      const id = JSON.stringify(tile);
      const old = previous?.get(id);
      if (old && old.due > now) {
        frame.leases.set(id, old);
        continue;
      }
      const phase = old?.phase ?? i % 4;
      const steady = !!old && interval <= 2;
      // Let one half of the static tiles skip the next frame first, then
      // alternate the halves. Never thin out the initial frame.
      const period = steady && (old.steady || phase < 2) ? interval * 2 : interval;
      const seconds = (period + (steady ? 2.25 : 1.75)) / 20;
      // A late frame must not collapse the two renewal groups into one.
      const due = steady && old.steady && old.due + period > now ? old.due + period : now + period;
      frame.leases.set(id, { phase, due, steady });
      if (split && phase & 1) later.push([tile, seconds]);
      else send(tile, seconds);
    }
    if (later.length)
      clock.runTimeout(() => {
        if (surfaces.get(key) !== frame || !valid()) return;
        for (const [tile, seconds] of later) send(tile, seconds);
      }, 1);
    clock.runTimeout(() => {
      if (surfaces.get(key) === frame) surfaces.delete(key);
    }, interval + 3);
  };
}
