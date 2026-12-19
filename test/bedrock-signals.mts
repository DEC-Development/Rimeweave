/** Native-style subscriptions shared by integration tests loading complete example packs. */
export function signal() {
  const listeners = new Set<(event: any) => void>();
  return {
    subscribe(fn: (event: any) => void) {
      listeners.add(fn);
    },
    unsubscribe(fn: (event: any) => void) {
      listeners.delete(fn);
    },
    fire(event: unknown) {
      for (const fn of listeners) fn(event);
    },
  };
}

export function projectileSignals() {
  return {
    itemStartUse: signal(),
    itemReleaseUse: signal(),
    itemCompleteUse: signal(),
    itemStopUse: signal(),
    playerLeave: signal(),
    entitySpawn: signal(),
    projectileHitEntity: signal(),
    projectileHitBlock: signal(),
  };
}
