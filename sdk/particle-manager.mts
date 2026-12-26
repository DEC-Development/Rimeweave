import { particleLoopTicks, type ParticleAPI, type ParticleManager, type ParticleEffect, type ParticleId, type ParticleLocation, type ParticleVariableValues, type ParticleVariables } from "./particles.mts";

export interface ParticleLimits {
  readonly maxParticles: number;
  readonly maxEmittersPerTick: number;
  /** Estimate used for imported effects or expressions with an unknown upper bound. */
  readonly unknownEffectEstimate?: ParticleEstimate;
}

export interface ParticleEstimate {
  /** Upper bound on live particles produced by this emitter. */
  readonly particles: number;
  /** Full emitter and particle lifetime, in game ticks. */
  readonly lifetimeTicks: number;
  readonly priority?: number;
}

type Pending = { spawn: () => void; cost: number; lifetime: number; priority: number };

function positiveInteger(value: number, name: string) {
  if (!Number.isSafeInteger(value) || value < 1) throw Error("Invalid " + name);
  return value;
}

/** Limits the number of queued and active particles across all managed effects. */
export function createParticleQueue(api: ParticleAPI, options: ParticleLimits) {
  let capacity = positiveInteger(options.maxParticles, "particle capacity");
  let perTick = positiveInteger(options.maxEmittersPerTick, "emitter limit");
  const pending: Pending[] = [];
  const active: { cost: number; expires: number }[] = [];
  let reserved = 0, dropped = 0, lastTick = -1, emitted = 0;

  function enqueue(request: Pending): boolean {
    if (request.cost > capacity) { dropped++; return false; }
    let needed = reserved + request.cost - capacity;
    const victims: Pending[] = [];
    // Reclaim only pending work, starting with the lowest priority.
    for (let i = pending.length - 1; i >= 0 && needed > 0; i--) {
      const queued = pending[i];
      if (queued.priority >= request.priority) break;
      victims.push(queued);
      needed -= queued.cost;
    }
    if (needed > 0) { dropped++; return false; }
    for (const victim of victims) {
      pending.splice(pending.indexOf(victim), 1);
      reserved -= victim.cost;
      dropped++;
    }
    reserved += request.cost;
    pending.push(request);
    pending.sort((a, b) => b.priority - a.priority);
    return true;
  }

  function schedule<I extends ParticleId, V extends ParticleVariables>(
    effect: I | ParticleEffect<I, V>, location: ParticleLocation, cost: ParticleEstimate,
    variables?: Partial<ParticleVariableValues<NoInfer<V>>>,
  ): boolean {
    const priority = cost.priority ?? 0;
    if (!Number.isFinite(priority)) throw Error("Invalid particle priority");
    const target = { ...location }, values = variables && { ...variables };
    return enqueue({
      cost: positiveInteger(cost.particles, "particle cost"),
      lifetime: positiveInteger(cost.lifetimeTicks, "particle lifetime"),
      priority,
      spawn: () => {
        if (typeof effect === "string") api.spawn(effect, target, values as ParticleVariables | undefined);
        else api.spawn(effect, target, values);
      },
    });
  }

  return {
    schedule,
    setLimits(options: ParticleLimits) {
      capacity = positiveInteger(options.maxParticles, "particle capacity");
      perTick = positiveInteger(options.maxEmittersPerTick, "emitter limit");
      while (reserved > capacity && pending.length) {
        reserved -= pending.pop()!.cost;
        dropped++;
      }
    },
    /** Call from the game's tick event. Repeated calls in one tick share the same quota. */
    tick(tick: number) {
      if (!Number.isSafeInteger(tick) || tick < 0 || tick < lastTick) throw Error("Invalid particle manager clock");
      if (tick !== lastTick) {
        lastTick = tick;
        emitted = 0;
        for (let i = active.length - 1; i >= 0; i--) {
          if (active[i].expires > tick) continue;
          reserved -= active[i].cost;
          active.splice(i, 1);
        }
      }
      while (emitted < perTick && pending.length) {
        const request = pending.shift()!;
        emitted++;
        // A native spawn may throw after partially spawning. Reserve its lifetime
        // conservatively and never retry automatically.
        active.push({ cost: request.cost, expires: tick + request.lifetime });
        request.spawn();
      }
    },
    clearPending() {
      for (const request of pending) reserved -= request.cost;
      pending.length = 0;
    },
    get stats() {
      return { reserved, pending: pending.length, active: active.length, dropped };
    },
  };
}

type ParticleHost = { runInterval(callback: () => void, ticks: number): number; clearRun(handle: number): void };

/** Internal manager used by every runtime facade. Existing spawns pass through until configured. */
export function createParticleManager(api: ParticleAPI, system: ParticleHost): ParticleManager & { dispose(): void } {
  let queue: ReturnType<typeof createParticleQueue> | undefined;
  let timer: number | undefined, tick = 0;
  let unknown: ParticleEstimate = { particles: 100, lifetimeTicks: 100 };
  function costOf<I extends ParticleId, V extends ParticleVariables>(effect: I | ParticleEffect<I, V>): ParticleEstimate {
    if (typeof effect === "string") return unknown;
    const { definition } = effect;
    if (definition.estimate) return definition.estimate;
    const rate = definition.emitter.rate;
    const count = rate.kind === "instant" ? rate.count : rate.maxParticles;
    const lifetime = definition.particle.lifetime;
    const loop = definition.emitter.loop;
    const duration = definition.emitter.duration ?? (rate.kind === "instant" ? 0 : undefined);
    if (loop || rate.kind === "manual")
      return {
        particles: typeof count === "number" ? Math.max(1, Math.ceil(count)) : unknown.particles,
        lifetimeTicks: (loop ? particleLoopTicks(loop) : 20) +
          (typeof lifetime === "number" ? Math.max(1, Math.ceil(lifetime * 20)) + 1 : unknown.lifetimeTicks),
        priority: unknown.priority,
      };
    if (typeof count === "number" && typeof lifetime === "number" && typeof duration === "number")
      return { particles: Math.max(1, Math.ceil(count)), lifetimeTicks: Math.max(1, Math.ceil((duration + lifetime) * 20)) };
    return unknown;
  }
  return {
    setLimits(options) {
      unknown = options.unknownEffectEstimate ?? { particles: 100, lifetimeTicks: 100 };
      if (queue) queue.setLimits(options);
      else queue = createParticleQueue(api, options);
      timer ??= system.runInterval(() => queue?.tick(++tick), 1);
    },
    spawn<I extends ParticleId, V extends ParticleVariables>(
      effect: I | ParticleEffect<I, V>, location: ParticleLocation, variables?: Partial<ParticleVariableValues<NoInfer<V>>>,
    ) {
      if (queue) {
        const cost = costOf(effect);
        queue.schedule(effect, location, cost, variables);
        queue.tick(tick);
      } else if (typeof effect === "string") api.spawn(effect, location, variables as ParticleVariables | undefined);
      else api.spawn(effect, location, variables);
    },
    get stats() { return queue?.stats ?? { reserved: 0, pending: 0, active: 0, dropped: 0 }; },
    dispose() {
      if (timer !== undefined) system.clearRun(timer);
      queue?.clearPending();
      queue = undefined;
      timer = undefined;
    },
  };
}
