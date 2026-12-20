import type { system } from "../runtime.d.mts";

export interface Frame {
  readonly tick: number;
  readonly seconds: number;
  readonly delta: number;
}

/** Simulation clock, independent of the native client's display refresh rate. */
export function onFrame(
  clock: Pick<typeof system, "runInterval" | "clearRun">,
  ticks: number,
  draw: (frame: Frame) => void,
) {
  if (!Number.isSafeInteger(ticks) || ticks < 1) throw RangeError("Invalid frame interval");
  let tick = 0,
    active = true;
  const handle = clock.runInterval(() => {
    if (!active) return;
    tick += ticks;
    draw({ tick, seconds: tick / 20, delta: ticks / 20 });
  }, ticks);
  return () => {
    if (active) clock.clearRun(handle);
    active = false;
  };
}
