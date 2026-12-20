import type { HudAPI, HudDefinition, HudState } from "./index.mts";
import {
  layoutHud,
  mergeHudState,
  applyHudPointer,
  resolveHud,
  hudGeometrySignature,
  assertHudGeometry,
  type HudFrame,
} from "./layout.mts";
import { encodeHud, hideTitle } from "./title-packet.mts";
interface Transport {
  open?(player: string, screen: string): void;
  send(player: string, frame: HudFrame | null, wire?: string): void;
  players(): readonly { id: string }[];
  refresh?: boolean;
}
export function createHudRuntime(
  namespace: string,
  system: { runInterval(fn: () => void, ticks: number): number; clearRun(handle: number): void },
  transport: Transport,
): HudAPI & { dispose(): void } {
  const active = new Map<
    string,
    { def: HudDefinition; state: HudState; frame: HudFrame; wire?: string }
  >();
  let timer: number | undefined;
  const layouts = new WeakMap<HudDefinition, string>();
  const send = (id: string, entry: NonNullable<ReturnType<typeof active.get>>) =>
    transport.send(id, entry.frame, entry.wire);
  function start() {
    if (timer !== undefined) return;
    timer = system.runInterval(() => {
      const online = new Set(transport.players().map((player) => player.id));
      for (const [id, entry] of active) {
        if (!online.has(id)) active.delete(id);
        else if (transport.refresh) send(id, entry);
      }
      if (!active.size) stop();
    }, 20);
  }
  function stop() {
    if (timer !== undefined) {
      system.clearRun(timer);
      timer = undefined;
    }
  }
  function set(id: string, def: HudDefinition, state: HudState, layout = layoutHud(def, state)) {
    if (def.render) {
      let expected = layouts.get(def);
      if (!expected) {
        expected = hudGeometrySignature(layoutHud(def));
        layouts.set(def, expected);
      }
      assertHudGeometry(layout, expected);
    }
    const frame = resolveHud(layout, state),
      wire = transport.refresh ? encodeHud(namespace, layout, state) : undefined;
    const previous = active.get(id);
    const entry = { def, state, frame, wire };
    if (
      previous?.def !== def ||
      JSON.stringify(previous.frame) !== JSON.stringify(frame) ||
      previous.wire !== wire
    )
      send(id, entry);
    active.set(id, entry);
    start();
  }
  return {
    open(player, definition) {
      if (!definition.screen) throw Error("Expected a screen defined with defineScreen");
      if (!transport.open) throw Error("This runtime does not support interactive screens");
      transport.open(player.id, definition.id);
    },
    show(player, definition, state = {}) {
      const def = definition as unknown as HudDefinition;
      set(player.id, def, mergeHudState(def, def.state, state as HudState));
    },
    update(player, definition, state) {
      const previous = active.get(player.id);
      if (!previous || previous.def !== (definition as unknown as HudDefinition))
        throw Error("HUD is not active for this player");
      set(player.id, previous.def, mergeHudState(previous.def, previous.state, state as HudState));
    },
    pointer(player, definition, event) {
      const entry = active.get(player.id);
      if (!entry || entry.def !== (definition as unknown as HudDefinition))
        throw Error("HUD is not active for this player");
      const state = applyHudPointer(entry.def, entry.state, event);
      set(player.id, entry.def, state);
      return JSON.parse(JSON.stringify(state));
    },
    hide(player) {
      if (active.delete(player.id)) transport.send(player.id, null, hideTitle(namespace));
      if (!active.size) stop();
    },
    dispose() {
      if (!active.size) {
        stop();
        return;
      }
      const online = new Set(transport.players().map((player) => player.id));
      for (const id of active.keys())
        if (online.has(id)) transport.send(id, null, hideTitle(namespace));
      active.clear();
      stop();
    },
  };
}
