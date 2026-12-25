import { At, Stack, Rect, Text, type Color } from "@dec-development/rimeweave/ui";
import { defineItem } from "@dec-development/rimeweave/item";
import { defineRecipe } from "@dec-development/rimeweave/recipe";
import { guide, mark, forget, disconnected } from "./gate-preview.mts";
import { framed, placed, ratio, settings, options, factors, type Gate } from "./gate-tools.mts";
import { render, type Surface } from "@dec-development/rimeweave/render";
import {
  hud,
  system,
  world,
  vec,
  type Entity,
  type Player,
  type Vector3,
} from "@dec-development/rimeweave/runtime";

export const key = defineItem({
  id: "fold_key",
  displayName: "折界器",
  texture: "textures/item/fold_key",
  creative: "tools",
  maxStackSize: 1,
  handEquipped: true,
  onUseOnBlock(_self, user, { block }) {
    const player = world.getPlayer(user.id);
    if (player) use(player, block);
  },
  onUse(_self, user) {
    const player = world.getPlayer(user.id);
    if (player) use(player);
  },
});

defineRecipe({
  id: "fold_key",
  kind: "shaped",
  pattern: [" CG", " EC", "B  "],
  key: {
    C: "minecraft:copper_ingot",
    G: "minecraft:gold_ingot",
    E: "minecraft:ender_pearl",
    B: "minecraft:blaze_rod",
  },
  result: { item: key.id },
});

interface Pair {
  dimension: string;
  first: Gate;
  second?: Gate;
  previous: Vector3;
  warped: boolean;
  scale: number;
}
const pairs = new Map<string, Pair>();

// The two ends wind in opposite directions. Keep the rim fixed and magnify the core.
function vortex(sign: number) {
  return render.sampleWarp((u, v) => {
    const x = 2 * u - 1,
      y = 2 * v - 1;
    const r2 = x * x + y * y;
    if (r2 >= 1) return [u, v];
    const weight = (1 - r2) ** 2;
    const angle = sign * 1.45 * weight;
    const c = Math.cos(angle),
      s = Math.sin(angle);
    const scale = (1 - 0.34 * weight) / 2;
    return [0.5 + scale * (x * c - y * s), 0.5 + scale * (x * s + y * c)];
  }, 2.8);
}
const warps = render.supportsWorldView ? { cyan: vortex(1), gold: vortex(-1) } : undefined;

// The physical opening masks the image. Its projected window has the same
// uniform scale as the traveller, even for a manually selected ratio.
function scaledWindow(from: Surface, to: Surface, scale: number): Surface {
  const height = from.height * scale;
  const { up } = render.surfaceAxes(to);
  const offset = Math.abs(to.normal.y) < 1e-6 ? (height - to.height) / 2 : 0;
  return {
    ...to,
    center: vec.add(to.center, vec.scale(up, offset)),
    width: from.width * scale,
    height,
  };
}

function bind(
  player: Player,
  id: "cyan" | "gold",
  from: Surface,
  to: Surface,
  warped = false,
  scale = 1,
) {
  const window = scaledWindow(from, to, scale);
  const grid = render.sampleSpace(
    render.surfaceTransform(from, window, scale).point,
    vec.subtract(from.center, vec.of(96, 96, 96)),
    vec.of(192, 192, 192),
    2,
  );
  render.setWorldView(
    player,
    id,
    { grid, window, follow: true, warp: warped ? warps?.[id] : undefined },
    from,
  );
}

// Save the portal geometry, never the transient camera grid or the last movement segment.
type SavedPair = Omit<Pair, "previous"> & { mode: number };
const sessions = new Map<string, string>();
function saved(player: Player): Record<string, SavedPair> {
  const raw = player.data.get<string>("fold.gates");
  return raw ? JSON.parse(raw) : {};
}
function persist(player: Player) {
  const all = saved(player);
  const pair = pairs.get(player.id);
  if (pair) {
    const { previous, ...gate } = pair;
    all[pair.dimension] = { ...gate, mode: options(player).ratio };
  } else delete all[player.dimension.id];
  if (Object.keys(all).length) player.data.set("fold.gates", JSON.stringify(all));
  else player.data.delete("fold.gates");
}
function attach(player: Player, pair: Pair) {
  outline(player, pair.first, true);
  if (!pair.second) return;
  outline(player, pair.second, false);
  bind(player, "cyan", pair.first, pair.second, pair.warped, pair.scale);
  bind(player, "gold", pair.second, pair.first, pair.warped, 1 / pair.scale);
}
function restore(player: Player) {
  const id = player.id,
    dimension = player.dimension.id;
  if (sessions.get(id) === dimension) return;
  if (sessions.has(id)) detach(player);
  sessions.set(id, dimension);
  const factor = player.data.get<number>("fold.factor") ?? 1;
  if (factor !== 1 && player.setScaleFactor) {
    player.setScaleFactor(factor);
    factors.set(id, factor);
  }
  const gate = saved(player)[dimension];
  if (!gate) return;
  options(player).ratio = gate.mode;
  const pair = { ...gate, previous: player.position };
  pairs.set(id, pair);
  attach(player, pair);
}
function clear(player: Player) {
  detach(player);
  persist(player);
}
function detach(player: Player) {
  forget(player);
  settings.delete(player.id);
  if (!pairs.delete(player.id)) return;
  for (const id of ["cyan", "gold"]) {
    render.clearWorldView(player, id);
    render.clearSurface(player, id);
  }
}

function outline(player: Player, surface: Gate, first: boolean) {
  if (surface.hidden) return;
  const w = surface.width / 2,
    h = surface.height / 2;
  const color = first ? 0x39eee1 : 0xffb540;
  const bars: [number, number, number, number, number][] = [];
  for (const sign of [-1, 1]) {
    bars.push(
      [sign * (w - 0.04), 0, 0.08, 2 * h, 0x231d3d],
      [0, sign * (h - 0.04), 2 * w - 0.16, 0.08, 0x231d3d],
    );
    bars.push(
      [sign * (w - 0.105), 0, 0.05, 2 * h - 0.16, color],
      [0, sign * (h - 0.105), 2 * w - 0.26, 0.05, color],
    );
    for (const side of [-1, 1])
      bars.push([sign * (w - 0.18), side * (h - 0.18), 0.1, 0.1, 0xfff0bd]);
  }
  render.drawRects(
    player,
    first ? "cyan" : "gold",
    { ...surface, center: vec.add(surface.center, vec.scale(surface.normal, 0.015)) },
    bars,
  );
}

const sizes = Array.from({ length: 12 }, (_, i) => `${i + 1} 格`);
function openPanel(player: Player, pair?: Pair) {
  const s = options(player);
  const rows = [
    { label: "宽度", choices: sizes, selected: s.width - 1 },
    { label: "高度", choices: sizes, selected: s.height - 1 },
    { label: "朝向", choices: ["竖直", "地板", "天花板", "倾斜", "嵌入"], selected: s.plane },
    { label: "门框", choices: ["显示", "隐藏"], selected: Number(s.invisible) },
    { label: "缩放", choices: ["自动", "0.5×", "2×", "1×"], selected: s.ratio },
    { label: "自身", choices: player.setScaleFactor ? ["保持", "恢复原大"] : ["保持"], selected: 0 },
  ];
  if (pair?.second)
    rows.push({ label: "门面", choices: ["线性", "漩涡"], selected: Number(pair.warped) });
  s.panel = hud.openChoices(player, {
    title: pair?.second
      ? "折界器   /   已连通    ·    尺寸与方向用于下次放置"
      : pair
        ? "折界器   /   放置金门"
        : "折界器   /   放置青门",
    rows,
    preview: ([x, y, plane, hidden, mode]) => {
      const accent: Color = pair ? "#ffbf61" : "#44e4cd";
      const width = x + 1,
        height = y + 1,
        unit = Math.min(64 / width, 62 / height, 16);
      const w = Math.round(width * unit),
        h = Math.round(height * unit * (plane === 1 || plane === 2 ? 0.42 : 1));
      const left = 45 - Math.floor(w / 2),
        top = 52 - Math.floor(h / 2);
      const rect = (x: number, y: number, w: number, h: number, color: Color) =>
        At(x, y, Rect(color, w, h));
      const text = (y: number, t: string, color: Color) =>
        At(0, y, Text(t, { width: 90, align: "center", color }));
      const lines = [
        text(8, ["竖直门", "地板门", "天花板门", "倾斜门", "嵌入门洞"][plane], accent),
      ];
      for (let i = 0; i < 7; i++)
        lines.push(rect(9 + i * 12, 21, 1, 63, "#182638"), rect(9, 22 + i * 10, 73, 1, "#182638"));
      for (let i = 0; i < h; i++) {
        const shift = plane === 3 ? Math.round((0.5 - i / h) * 13) : 0;
        const inset =
          plane === 1 || plane === 2 ? Math.floor((plane === 1 ? 1 - i / h : i / h) * w * 0.12) : 0;
        const edge = i < 2 || i >= h - 2;
        const color = hidden || plane === 4 ? "#54758a" : accent;
        if (w > 2 * inset) lines.push(rect(left + shift + inset, top + i, w - 2 * inset, 1, color));
        if (!edge && w - 2 * inset > 4)
          lines.push(
            rect(
              left + shift + inset + 2,
              top + i,
              w - 2 * inset - 4,
              1,
              pair ? "#463322" : "#103b46",
            ),
          );
      }
      const scale = [pair ? (pair.second?.height ?? height) / pair.first.height : 0, 0.5, 2, 1][
        mode
      ];
      lines.push(
        text(90, plane === 4 ? "选择两个外角" : `${width} × ${height} 格`, "#edf3ff"),
        rect(10, 105, 70, 1, "#304155"),
        text(
          113,
          `青 → 金  ${scale ? +Math.max(0.25, Math.min(4, scale)).toFixed(2) + "×" : "自动"}`,
          "#ffd287",
        ),
      );
      return Stack(lines);
    },
  });
}
function adjust(player: Player, values: number[], pair?: Pair) {
  const s = options(player);
  const [width, height, plane, hidden, mode, reset, warp] = values;
  s.width = width + 1;
  s.height = height + 1;
  if (s.plane !== plane) delete s.corner;
  s.plane = plane;
  s.invisible = !!hidden;
  s.ratio = mode;
  if (pair) {
    const update = pair.second && pair.warped !== !!warp;
    if (pair.second) {
      pair.warped = !!warp;
      const scale = ratio(player, pair.first, pair.second);
      if (update || scale !== pair.scale) {
        pair.scale = scale;
        attach(player, pair);
      }
    }
    persist(player);
  }
  if (reset && player.setScaleFactor) {
    const pos = player.position;
    if (!player.findFreePosition!(pos, pos, pos, 1 / (factors.get(player.id) ?? 1))) {
      player.actionBar("空间不足，无法恢复体型");
      return;
    }
    player.setScaleFactor(1);
    factors.delete(player.id);
    player.data.delete("fold.factor");
  }
}
function target(player: Player) {
  const reach = (player.gameMode === "creative" ? 5 : 4.5) * (player.scale ?? 1);
  return player.dimension.raycastBlock(player.eyePosition, player.viewDirection, reach)?.block
    .position;
}
function candidate(player: Player, block: Vector3, pair?: Pair) {
  const s = options(player);
  const gate = s.plane === 4 ? framed(player, block) : placed(player, block);
  if (!gate) return;
  const scale = pair ? ratio(player, pair.first, gate) : 1;
  const facing = vec.dot(vec.subtract(player.eyePosition, gate.center), gate.normal);
  const valid =
    facing >= (s.plane === 0 ? 1 : 0.001) &&
    (!pair || vec.distance(gate.center, pair.first.center) >= 4) &&
    !!exitPosition(player, gate, gate.center, scale);
  return { gate, scale, valid };
}
function preview(player: Player, pair?: Pair) {
  if (player.equipment.get("mainhand")?.typeId !== "lookingglass:fold_key") {
    forget(player);
    const s = settings.get(player.id);
    if (s) delete s.panel;
    return;
  }
  const s = options(player);
  if (s.panel) {
    const values = s.panel();
    if (values === undefined) return;
    delete s.panel;
    if (values) adjust(player, values, pair);
    return;
  }
  if (pair?.second) {
    forget(player);
    return;
  }
  const block = target(player);
  if (!block) {
    forget(player);
    return;
  }
  const result = candidate(player, block, pair);
  if (!result) {
    mark(player, block, !!s.corner);
    return;
  }
  guide(player, result.gate, !!pair, result.scale, result.valid);
}
function use(player: Player, block?: Vector3) {
  if (!render.supportsWorldView) return;
  restore(player);
  const pair = pairs.get(player.id),
    s = options(player);
  if (player.movement.sneaking) {
    if (s.panel) delete s.panel;
    else if (s.plane === 4) {
      delete s.corner;
      s.plane = 0;
    } else {
      const { width, height, plane, invisible, ratio } = s;
      clear(player);
      Object.assign(options(player), { width, height, plane, invisible, ratio });
    }
    forget(player);
    return;
  }
  if (s.panel) return;
  if (!block || pair?.second) {
    forget(player);
    openPanel(player, pair);
    return;
  }
  // Match the collision ray even when the vanilla outline selects grass above the ground.
  block = target(player) ?? block;
  if (s.plane === 4 && !s.corner) {
    s.corner = block;
    forget(player);
    return;
  }
  const result = candidate(player, block, pair);
  if (!result?.valid) return;
  forget(player);
  if (s.plane === 4) {
    delete s.corner;
    s.plane = 0;
  }
  const surface = result.gate;
  if (!pair) {
    pairs.set(player.id, {
      first: surface,
      dimension: player.dimension.id,
      previous: player.position,
      warped: false,
      scale: 1,
    });
    persist(player);
    outline(player, surface, true);
    return;
  }
  pair.second = surface;
  pair.previous = player.position;
  pair.scale = result.scale;
  persist(player);
  attach(player, pair);
}

// Search only on the outgoing side. Native collision uses the destination body size.
function exitPosition(
  player: Entity,
  gate: Surface,
  target: Vector3,
  sizeRatio: number,
  body?: Body,
) {
  const { up, right, front } = render.surfaceAxes(gate);
  const scale = (player as Player).scale ?? 1;
  const half = vec.scale(
    body
      ? vec.of(body.width, body.height, body.width)
      : vec.of(0.6 * scale, 1.8 * scale, 0.6 * scale),
    sizeRatio / 2,
  );
  const center = vec.add(gate.center, vec.scale(front, 1.5));
  const span = (axis: "x" | "y" | "z") =>
    Math.max(
      0.001,
      (Math.abs(right[axis]) * gate.width) / 2 +
        (Math.abs(up[axis]) * gate.height) / 2 +
        Math.abs(front[axis]) * 1.5 -
        (1 - Math.abs(front[axis])) * half[axis],
    );
  const radius = vec.of(span("x"), span("y"), span("z"));
  const feet = vec.subtract(center, vec.of(0, half.y, 0));
  return player.findFreePosition!(
    target,
    vec.subtract(feet, radius),
    vec.add(feet, radius),
    sizeRatio,
  );
}

type Body = ReturnType<NonNullable<Entity["getBody"]>>;
// A creature can rest on a solid block slightly below the floor portal.
// Treat that contact as entry only until it has moved clear of the exit.
function travel(
  actor: Entity,
  a: Surface,
  b: Surface,
  start: Vector3,
  end: Vector3,
  ratio: number,
  body?: Body,
) {
  const player = actor as Player;
  const size = body ? 1 : (player.scale ?? 1);
  const radius = body ? body.width / 2 : 0.3 * size,
    half = body ? body.height / 2 : 0.9 * size;
  const support = vec.of(0, half * (1 - a.normal.y), 0);
  const tip = vec.add(end, support);
  let hit = render.intersectSurface(a, vec.add(start, support), tip);
  if (
    !hit &&
    body &&
    a.normal.y > 0.999 &&
    body.position.y <= start.y &&
    Math.abs(tip.y - a.center.y) <= 0.09
  ) {
    hit = render.intersectSurface(
      a,
      vec.add(tip, vec.of(0, 0.1, 0)),
      vec.subtract(tip, vec.of(0, 0.1, 0)),
    );
  }
  if (!hit) return false;
  const { right, up } = render.surfaceAxes(a);
  const extent = (v: Vector3) => radius * (Math.abs(v.x) + Math.abs(v.z)) + half * Math.abs(v.y);
  if (
    Math.abs(hit.horizontal) + extent(right) > a.width / 2 + 0.001 ||
    Math.abs(hit.vertical) + extent(up) > a.height / 2 + 0.001
  )
    return false;
  const old = body?.factor ?? factors.get(player.id) ?? 1;
  const next = actor.setScaleFactor ? Math.max(0.0625, Math.min(16, old * ratio)) : old;
  const transform = render.surfaceTransform(a, scaledWindow(a, b, ratio), ratio);
  const mapped = transform.point(vec.add(end, support));
  const feet = vec.subtract(mapped, vec.of(0, half * (next / old) * (1 - b.normal.y), 0));
  const landing = exitPosition(actor, b, feet, next / old, body);
  if (!landing) {
    if (body) return false;
    player.teleport({ ...start, dimension: player.dimension.id });
    return true;
  }
  const look = transform.direction(actor.viewDirection);
  const horizontal = Math.hypot(look.x, look.z);
  const fallback = Math.abs(b.normal.y) > 0.999 ? render.surfaceAxes(b).up : b.normal;
  const heading = horizontal < 0.01 ? fallback : look;
  const yaw = (Math.atan2(-heading.x, heading.z) * 180) / Math.PI;
  let pitch = (-Math.atan2(look.y, horizontal) * 180) / Math.PI;
  if (body) {
    const velocity = transform.direction(actor.velocity);
    if (next !== old) actor.setScaleFactor?.(next);
    actor.teleport({ ...landing, dimension: actor.dimension.id }, { yaw, pitch });
    actor.velocity = velocity;
    return true;
  }
  const rotation = player.rotation;
  if (Math.abs(a.normal.y) > 1e-5 || Math.abs(b.normal.y) > 1e-5) {
    // Ease the camera back to an upright horizon while momentum follows the full 3D rotation.
    pitch = 0;
  }
  if (next !== old) {
    player.setScaleFactor?.(next);
    factors.set(player.id, next);
    if (next === 1) player.data.delete("fold.factor");
    else player.data.set("fold.factor", next);
  }
  const velocity = transform.direction(actor.velocity);
  player.teleport(
    { ...landing, dimension: player.dimension.id },
    {
      relativeYaw: ((yaw - rotation.yaw + 540) % 360) - 180,
      relativePitch: pitch - rotation.pitch,
    },
  );
  player.velocity = velocity;
  return true;
}

let exits = new Map<string, Surface>();
function animals(player: Player, from: Gate, to: Gate, scale: number, locks: Map<string, Surface>) {
  const radius = Math.hypot(from.width, from.height) / 2 + 3;
  for (const mob of player.dimension.getEntities({ location: from.center, radius })) {
    if (locks.has(mob.id) || mob.typeId === "minecraft:player") continue;
    const body = mob.getBody!();
    if (!body.animal) continue;
    const { position, previous } = body;
    if (exits.get(mob.id) === from) {
      const center = vec.add(position, vec.of(0, body.height / 2, 0));
      const { front, right, up } = render.surfaceAxes(from);
      const delta = vec.subtract(center, from.center);
      if (
        Math.abs(vec.dot(delta, front)) <= 0.14 + (Math.abs(front.y) * body.height) / 2 &&
        Math.abs(vec.dot(delta, right)) <= from.width / 2 &&
        Math.abs(vec.dot(delta, up)) <= from.height / 2
      )
        locks.set(mob.id, from);
      continue;
    }
    if (
      vec.distance(previous, position) > 8 ||
      !mob.isAlive ||
      mob.vehicle ||
      mob.passengers.length
    )
      continue;
    if (travel(mob, from, to, previous, position, scale, body)) locks.set(mob.id, to);
  }
}
if (render.supportsWorldView)
  system.runInterval(() => {
    const online = new Set<string>();
    const locks = new Map<string, Surface>();
    // The connection list can outlive the level entity by one tick during shutdown.
    for (const { id } of world.getPlayers()) {
      const player = world.getPlayer(id);
      if (!player) continue;
      online.add(id);
      if (!player.isAlive) {
        forget(player);
        settings.delete(id);
        sessions.delete(id);
        pairs.delete(id);
        factors.delete(id);
        continue;
      }
      restore(player);
      const pair = pairs.get(id);
      preview(player, pair);
      if (!pair) continue;
      const { first, second, previous } = pair;
      if (!second) continue;
      animals(player, first, second, pair.scale, locks);
      animals(player, second, first, 1 / pair.scale, locks);
      const end = player.position;
      if (vec.distance(previous, end) <= 8) {
        if (!travel(player, first, second, previous, end, pair.scale))
          travel(player, second, first, previous, end, 1 / pair.scale);
      }
      pair.previous = player.position;
    }
    exits = locks;
    for (const id of sessions.keys())
      if (!online.has(id)) {
        disconnected(id);
        sessions.delete(id);
        pairs.delete(id);
        settings.delete(id);
        factors.delete(id);
      }
  }, 1);
