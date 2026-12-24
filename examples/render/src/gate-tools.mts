import { render, type Surface } from "@dec-development/rimeweave/render";
import { hud, vec, type Player, type Vector3 } from "@dec-development/rimeweave/runtime";

export const ratios = [0, 0.5, 2, 1] as const;
export interface Settings {
  width: number;
  height: number;
  plane: number;
  invisible: boolean;
  ratio: number;
  panel?: ReturnType<typeof hud.openChoices>;
  corner?: Vector3;
  dimension: string;
}
export const factors = new Map<string, number>();
export const settings = new Map<string, Settings>();
export function options(p: Player) {
  let s = settings.get(p.id);
  if (!s || s.dimension !== p.dimension.id) {
    s = { width: 3, height: 3, plane: 0, invisible: false, ratio: 0, dimension: p.dimension.id };
    settings.set(p.id, s);
  }
  return s;
}
export type Gate = Surface & { hidden: boolean };
export function ratio(player: Player, a: Gate, b: Gate) {
  return Math.max(0.25, Math.min(4, ratios[options(player).ratio] || b.height / a.height));
}
export function placed(player: Player, block: Vector3): Gate | undefined {
  const { width, height, plane, invisible } = options(player);
  const base = vec.of(block.x + 0.5, block.y + 1, block.z + 0.5);
  const d = vec.subtract(player.position, base);
  const facing =
    Math.abs(d.x) > Math.abs(d.z)
      ? vec.of(Math.sign(d.x), 0, 0)
      : vec.of(0, 0, Math.sign(d.z) || 1);
  const hidden = invisible;
  if (plane === 1 || plane === 2) {
    const sign = plane === 1 ? 1 : -1;
    const center = vec.add(base, vec.of(0, sign === 1 ? 0.08 : -1.08, 0));
    return { center, normal: vec.of(0, sign, 0), up: vec.scale(facing, -1), width, height, hidden };
  }
  if (plane === 3) {
    // Place the center on the sight ray so a tilted plane can be suspended over a void.
    const center = vec.add(
      player.eyePosition,
      vec.scale(player.viewDirection, Math.max(1, vec.distance(base, player.eyePosition) - 0.5)),
    );
    return { center, normal: vec.scale(player.viewDirection, -1), width, height, hidden };
  }
  return { center: vec.add(base, vec.of(0, height / 2, 0)), normal: facing, width, height, hidden };
}

/** Two opposite outer corner blocks enclose a rectangular aperture in any principal plane. */
export function framed(player: Player, block: Vector3): Gate | undefined {
  const a = options(player).corner;
  if (!a) return;
  const b = block;
  const dx = Math.abs(a.x - b.x),
    dy = Math.abs(a.y - b.y),
    dz = Math.abs(a.z - b.z);
  const center = vec.add(vec.scale(vec.add(a, b), 0.5), vec.of(0.5, 0.5, 0.5));
  const d = vec.subtract(player.eyePosition, center);
  const normal =
    dx === 0
      ? vec.of(Math.sign(d.x) || 1, 0, 0)
      : dy === 0
        ? vec.of(0, Math.sign(d.y) || 1, 0)
        : vec.of(0, 0, Math.sign(d.z) || 1);
  const width = (dx || dz) - 1,
    height = (dy || dz) - 1;
  if (
    (dx && dy && dz) ||
    [dx, dy, dz].filter((n) => n === 0).length !== 1 ||
    width < 1 ||
    height < 1 ||
    width > 12 ||
    height > 12
  ) {
    return;
  }
  const surface = { center, normal, width, height, hidden: true };
  const { right, up } = render.surfaceAxes(surface);
  for (let i = 0; i <= width + 1; i++)
    for (let j = 0; j <= height + 1; j++) {
      const p = vec.add(
        center,
        vec.add(vec.scale(right, i - (width + 1) / 2), vec.scale(up, j - (height + 1) / 2)),
      );
      const id = player.dimension.getBlock(
        vec.of(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)),
      )?.typeId;
      const edge = i === 0 || j === 0 || i === width + 1 || j === height + 1;
      if (
        !id ||
        edge === /^minecraft:(air|cave_air|void_air|water|short_grass|tall_grass)$/.test(id)
      ) {
        return;
      }
    }
  return surface;
}
