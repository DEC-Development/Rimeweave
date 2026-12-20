import type { Player, system } from "../runtime.d.mts";

export interface RenderContext {
  readonly clock: typeof system;
  getPlayer(id: string): Player | undefined;
}
const contexts = new WeakMap<object, RenderContext>();

export function renderContext(player: Player) {
  const runtime = contexts.get(player);
  if (!runtime?.clock) throw Error("Scene display needs an active Rimeweave runtime");
  return runtime;
}

// Keep native operations private to SDK-owned handles, including isolated runtimes.
type Invoke = (operation: string, args: Record<string, unknown>) => unknown;
const hosts = new WeakMap<object, Invoke>();

export function bindRenderHost(handle: object, invoke: Invoke, context?: RenderContext) {
  if (context) contexts.set(handle, context);
  hosts.set(handle, invoke);
}

export function renderHost(handle: object) {
  const invoke = hosts.get(handle);
  if (!invoke) throw Error("Expected a live Rimeweave player or dimension");
  return invoke;
}
