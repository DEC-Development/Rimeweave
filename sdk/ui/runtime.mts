import type { HudAPI, HudDefinition, HudState } from "./index.mts";
import {
  layoutHud,
  mergeHudState,
  resolveHud,
  encodeHud,
  utf8Length,
  hudGeometrySignature,
  assertHudGeometry,
  type HudLayout,
  type HudFrame,
} from "./layout.mts";
interface Transport {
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
    { def: HudDefinition; layout: HudLayout; state: HudState; frame: HudFrame; wire?: string }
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
    if (wire && utf8Length(wire) > 1024) throw Error("HUD payload exceeds 1024 characters");
    const previous = active.get(id);
    const entry = { def, layout, state, frame, wire };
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
    hide(player) {
      if (active.delete(player.id)) transport.send(player.id, null, "rw:" + namespace + ":hide");
      if (!active.size) stop();
    },
    dispose() {
      if (!active.size) {
        stop();
        return;
      }
      const online = new Set(transport.players().map((player) => player.id));
      for (const id of active.keys())
        if (online.has(id)) transport.send(id, null, "rw:" + namespace + ":hide");
      active.clear();
      stop();
    },
  };
}
