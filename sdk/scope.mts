export type Dispose = () => void;

export interface EntityResources {
  /** Register an unsubscribe or cleanup function. Returns an idempotent early release. */
  own(dispose: Dispose): Dispose;
  interval(callback: () => void, ticks: number): Dispose;
}

/** Owns resources whose lifetime follows an entity, machine, action, or session. */
export class Scope {
  private releases = new Set<Dispose>();
  private disposed = false;

  get closed() { return this.disposed; }

  own(dispose: Dispose): Dispose {
    let active = true;
    const release = () => {
      if (!active) return;
      active = false;
      this.releases.delete(release);
      dispose();
    };
    if (this.disposed) release();
    else this.releases.add(release);
    return release;
  }

  child(): Scope {
    const child = new Scope();
    const release = this.own(() => child.close());
    child.own(release);
    return child;
  }

  interval(system: { runInterval(callback: () => void, ticks: number): number; clearRun(handle: number): void },
    callback: () => void, ticks: number): Dispose {
    if (this.disposed) throw Error("Scope is closed");
    const handle = system.runInterval(() => { if (!this.disposed) callback(); }, ticks);
    return this.own(() => system.clearRun(handle));
  }

  close(): void {
    if (this.disposed) return;
    this.disposed = true;
    const errors: unknown[] = [];
    for (const release of [...this.releases].reverse()) {
      try { release(); }
      catch (error) { errors.push(error); }
    }
    if (errors.length) throw new AggregateError(errors, "Resource cleanup failed");
  }
}
