import type { Simulation, Controls, Position } from "./index.mts";

export const ticksPerSecond = 20;
type Pose = Position & { yaw: number };
function pose({ x, y, z, yaw }: Pose) {
  return { x, y, z, yaw };
}
function blend(a: Pose, b: Pose, f: number) {
  const angle = b.yaw - a.yaw;
  return {
    x: a.x + (b.x - a.x) * f,
    y: a.y + (b.y - a.y) * f,
    z: a.z + (b.z - a.z) * f,
    yaw: a.yaw + Math.atan2(Math.sin(angle), Math.cos(angle)) * f,
  };
}

/** Only cache transforms. A render frame never clones the world or runs fractional game logic. */
export class SimulationClock {
  readonly sim: Simulation;
  private fraction = 0;
  private previous?: Pose;
  private actors = new Map<number, Pose & { age: number; state: string }>();
  private steps = 0;
  private stride = 0;
  constructor(sim: Simulation) {
    this.sim = sim;
  }

  /** Rebase after a teleport, restore or debugger edit. */
  reset() {
    this.previous = undefined;
    this.actors.clear();
    this.fraction = this.steps = this.stride = 0;
  }
  advance(seconds: number, input: Controls = {}) {
    if (!Number.isFinite(seconds) || seconds < 0) throw new RangeError("Invalid frame duration");
    this.fraction += seconds * ticksPerSecond;
    const count = Math.floor(this.fraction + 1e-9);
    this.fraction = Math.max(0, this.fraction - count);
    for (let n = 0; n < count; n++) {
      this.previous = pose(this.sim.player);
      this.actors.clear();
      for (const a of this.sim.actors)
        this.actors.set(a.uid, { ...pose(a), age: a.age, state: a.state });
      this.sim.step(1, input);
      this.steps += this.stride;
      this.stride = Math.hypot(
        this.sim.player.x - this.previous.x,
        this.sim.player.z - this.previous.z,
      );
    }
  }
  get distance() {
    return this.steps + this.stride * this.fraction;
  }
  get player() {
    const p = this.sim.player;
    return this.previous ? blend(this.previous, p, this.fraction) : pose(p);
  }
  actor(a: Simulation["actors"][number]) {
    const old = this.actors.get(a.uid);
    const age =
      old && old.state === a.state && old.age + 1 === a.age ? old.age + this.fraction : a.age;
    return { ...(old ? blend(old, a, this.fraction) : pose(a)), age };
  }
}

/** Heading is in radians from +Z towards +X. Input is relative to the camera. */
export function movement(heading: number, forward: number, right: number) {
  const s = Math.sin(heading),
    c = Math.cos(heading);
  return { x: s * forward - c * right, z: c * forward + s * right };
}
