import { Composition } from "./composition.mts";
import type { Player } from "../runtime.d.mts";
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
  choices?(op:"open"|"read"|"preview", args:object):unknown;
  open?(player: string, screen: string): void;
  send(player: string, frame: HudFrame | null, wire?: string): void;
  players(): readonly { id: string }[];
  livePlayers?(): readonly Player[];
  refresh?: boolean;
}
export function createHudRuntime(
  namespace: string,
  system: { runInterval(fn: () => void, ticks: number): number; clearRun(handle: number): void },
  transport: Transport,
): HudAPI & { dispose(): void } {
  const forms = new Map<string, object>();
  const active = new Map<
    string,
    {
      def: HudDefinition;
      state: HudState;
      frame: HudFrame;
      wire?: string;
      composition: Composition;
    }
  >();
  let timer: number | undefined,
    motionTimer: number | undefined,
    ticks = 0;
  type Live = HudDefinition & { read(player: Player): HudState; interval?: number };
  let mounted: Live | undefined;
  function stopMotion() {
    if (motionTimer !== undefined) system.clearRun(motionTimer);
    motionTimer = undefined;
  }
  function animate() {
    if (motionTimer !== undefined) return;
    motionTimer = system.runInterval(() => {
      ticks++;
      const changed = new Set<string>();
      if (mounted && (ticks - 1) % (mounted.interval ?? 2) === 0) {
        const players = transport.livePlayers!();
        const online = new Set(players.map((player) => player.id));
        for (const [id, entry] of active)
          if (entry.def === mounted && !online.has(id)) active.delete(id);
        for (const player of players) {
          const state = mounted.read(player);
          const current = active.get(player.id);
          if (current?.def === mounted && JSON.stringify(current.state) === JSON.stringify(state))
            continue;
          set(player.id, mounted, state);
          changed.add(player.id);
        }
      }
      let running = false;
      for (const [id, entry] of active) {
        if (!changed.has(id) && entry.composition.running) set(id, entry.def, entry.state);
        running ||= entry.composition.running;
      }
      if (!running && !mounted) stopMotion();
    }, 1);
  }
  const layouts = new WeakMap<HudDefinition, string>();
  const send = (id: string, entry: NonNullable<ReturnType<typeof active.get>>) =>
    transport.send(id, entry.frame, entry.wire);
  function start() {
    if (timer !== undefined) return;
    timer = system.runInterval(() => {
      const online = new Set(transport.players().map((player) => player.id));
      for (const id of forms.keys()) if (!online.has(id)) forms.delete(id);
      for (const [id, entry] of active) {
        if (!online.has(id)) active.delete(id);
        else if (transport.refresh) send(id, entry);
      }
      if (!active.size && !forms.size) stop();
    }, 20);
  }
  function stop() {
    if (timer !== undefined) {
      system.clearRun(timer);
      timer = undefined;
    }
  }
  function set(id: string, def: HudDefinition, state: HudState) {
    const previous = active.get(id);
    const composition = previous?.def === def ? previous.composition : new Composition();
    const layout = layoutHud(def, state, undefined, composition, ticks);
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
    const entry = { def, state, frame, wire, composition };
    if (
      previous?.def !== def ||
      (wire === undefined
        ? JSON.stringify(previous.frame) !== JSON.stringify(frame)
        : previous.wire !== wire)
    )
      send(id, entry);
    active.set(id, entry);
    start();
    if (composition.running) animate();
  }
  return {
    mount(definition) {
      if (mounted)
        throw Error("A player HUD is already mounted. Compose multiple panels with Stack.");
      const live = definition as unknown as Live;
      if (!transport.livePlayers || typeof live.read !== "function")
        throw Error("Player HUD requires a compiled game runtime");
      if (!Number.isInteger(live.interval ?? 2) || (live.interval ?? 2) < 1)
        throw Error("Invalid HUD interval");
      mounted = live;
      animate();
      return () => {
        if (mounted !== live) return;
        mounted = undefined;
        for (const [id, entry] of active)
          if (entry.def === live) {
            active.delete(id);
            transport.send(id, null, hideTitle(namespace));
          }
        if (!active.size) {
          if (!forms.size) stop();
          stopMotion();
        }
      };
    },
    openChoices({id},{title,rows,preview,skin}) {
      const send=transport.choices;
      if(!send)throw Error("This runtime does not support choice forms");
      if(!rows.length||rows.length>7||rows.some(r=>!Number.isInteger(r.selected)||r.selected<0||r.selected>=r.choices.length))throw RangeError("Invalid choice rows");
      const draw=(values:number[])=>resolveHud(layoutHud({id:"preview",anchor:"center",state:{},root:preview(values)}),{}).draw;
      if (skin && (rows.length > 2 || ![skin.background, skin.button, skin.selected, skin.hover].every(
        path => /^textures\/[a-z0-9_/-]+\.png$/.test(path)) || ![skin.ink, skin.label].every(color => /^#[0-9a-f]{6}$/i.test(color))))
        throw RangeError("Invalid choice skin or row count");
      const session = {};
      send("open", { id, title, rows, ...(skin ? { skin } : {}), draw: draw(rows.map(row => row.selected)) });
      forms.set(id, session);
      start();
      return () => {
        // Replacing a form also cancels its poller before it can consume the new reply.
        if (forms.get(id) !== session) return null;
        const reply = send("read", { id });
        if (reply == null) return undefined;
        forms.delete(id);
        if (typeof reply !== "string" || !/^~?\[\d+(, ?\d+)*\]$/.test(reply)) return null;
        const update = reply.startsWith("~");
        const values: number[] = JSON.parse(update ? reply.slice(1) : reply);
        if (values.length !== rows.length || !values.every((v,i) => v < rows[i].choices.length)) return null;
        if (!update) return values;
        send("preview", { id, draw: draw(values) });
        forms.set(id, session);
        return undefined;
      };
    },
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
      if (!active.size && !forms.size) stop();
    },
    dispose() {
      forms.clear();
      mounted = undefined;
      stopMotion();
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
