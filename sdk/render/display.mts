import type { Player } from "../runtime.d.mts";
import { axes, type Surface } from "./geometry.mts";
import { portalTiles } from "./portal.mts";
import { renderHost } from "./host.mts";
import { evaluate, type ProjectedFace } from "./projection.mts";
import { layers, transparent, type RenderTarget } from "./target.mts";

export interface Display extends Surface {
  id: string;
  /** Number of simulation ticks the frame remains visible. */
  ticks?: number;
  /** Reduce resolution when there are too many independent color regions. */
  maxTiles?: number;
}
type Tile = [
  x: number,
  y: number,
  width: number,
  height: number,
  color: number,
  block?: string,
  face?: number,
  u?: number,
  v?: number,
  u1?: number,
  v1?: number,
];

// The native rectangle can only represent axis-aligned UVs. Orient the
// axes once per planar face, using the gradient at the texture center.
function mapTile(tile: Tile, face: ProjectedFace, scaleX: number, scaleY: number) {
  const { q, material } = face;
  let { u, v } = face;
  const horizontal = (p: typeof u) => p[0] - 0.5 * q[0];
  const vertical = (p: typeof u) => p[1] - 0.5 * q[1];
  if (Math.abs(horizontal(v) * vertical(u)) > Math.abs(horizontal(u) * vertical(v))) [u, v] = [v, u];
  const [x, y, w, h] = tile;
  const left = x * scaleX,
    right = (x + w) * scaleX,
    top = y * scaleY,
    bottom = (y + h) * scaleY;
  const cx = (left + right) / 2,
    cy = (top + bottom) / 2;
  function sample(p: typeof u, s: number, t: number, reverse: boolean) {
    const divisor = evaluate(q, s, t);
    const raw = evaluate(p, s, t);
    const value = divisor > 1e-10 ? raw / divisor : raw > 0 ? 1 : 0;
    return Math.round(Math.max(0, Math.min(1, reverse ? 1 - value : value)) * 4096) / 4096;
  }
  const flipX = horizontal(u) < 0,
    flipY = vertical(v) < 0;
  const u0 = sample(u, left, cy, flipX),
    u1 = sample(u, right, cy, flipX);
  const v0 = sample(v, cx, top, flipY),
    v1 = sample(v, cx, bottom, flipY);
  tile.length = 5;
  const skin = "skin" in material;
  const [ox, oy, du, dv] = skin ? material.bounds : [0, 0, 1, 1];
  tile.push(
    skin ? "@" + material.skin : material.block,
    material.face,
    ox + du * Math.min(u0, u1),
    oy + dv * Math.min(v0, v1),
    ox + du * Math.max(u0, u1),
    oy + dv * Math.max(v0, v1),
  );

  // Compare the true midpoint with the linear UV the billboard would use.
  // Also measure shear across the other axis. One unit is a full texture.
  const errorX =
    w >= 2
      ? Math.max(
          Math.abs(sample(u, cx, cy, flipX) - (u0 + u1) / 2),
          Math.abs(sample(v, right, cy, flipY) - sample(v, left, cy, flipY)) / 2,
        )
      : 0;
  const errorY =
    h >= 2
      ? Math.max(
          Math.abs(sample(v, cx, cy, flipY) - (v0 + v1) / 2),
          Math.abs(sample(u, cx, bottom, flipX) - sample(u, cx, top, flipX)) / 2,
        )
      : 0;
  if (Math.max(errorX, errorY) <= 1 / 16) return;
  return { tile, face, axis: errorX > errorY ? 0 : 1, score: Math.max(errorX, errorY) * w * h } as const;
}

/** Merge equal runs across adjacent rows. Never send a partially drawn frame. */
export function tilesFor(target: RenderTarget, screen: Surface, limit: number) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 1024) throw RangeError("Expected 1..1024 tiles");
  const { width, height, pixels } = target;
  const layer = layers.get(target);
  // Textured scenes often exceed the limit by just a few edge strips.
  // Try the intermediate scale before discarding three quarters of the samples.
  for (let attempt = 0; ; attempt++) {
    const step = 2 ** Math.floor(attempt / 4),
      intermediate = attempt % 4;
    if (intermediate && (!layer || Math.min(width, height) / step < 8)) continue;
    const factor = (step * 8) / (8 - intermediate);
    const cols = Math.ceil(width / factor),
      rows = Math.ceil(height / factor);
    const tiles: Tile[] = [];
    const address = (x: number, y: number) =>
      Math.floor(((y + 0.5) * height) / rows) * width + Math.floor(((x + 0.5) * width) / cols);
    let previous: Tile[] = [];
    for (let y = 0; y < rows && tiles.length <= limit; y++) {
      const row: Tile[] = [];
      const sample = (x: number) => pixels[address(x, y)];
      for (let x = 0; x < cols; ) {
        const start = x,
          color = sample(x++);
        const face = layer?.faces[address(start, y)];
        while (x < cols && sample(x) === color && layer?.faces[address(x, y)] === face) x++;
        if (color === transparent) continue;
        const above = previous[start];
        if (
          above &&
          above[2] === x - start &&
          above[4] === color &&
          layer?.faces[address(start, y - 1)] === face
        ) {
          above[3]++;
          row[start] = above;
        } else {
          const tile: Tile = [start, y, x - start, 1, color];
          row[start] = tile;
          tiles.push(tile);
        }
      }
      previous = row;
    }
    if (tiles.length > limit) continue;
    if (layer) {
      const candidates: NonNullable<ReturnType<typeof mapTile>>[] = [];
      const sx = width / cols,
        sy = height / rows;
      for (const tile of tiles) {
        const face = layer.faces[address(tile[0], tile[1])];
        if (!face) continue;
        const split = mapTile(tile, face, sx, sy);
        if (split) candidates.push(split);
      }
      // Refine the most distorted rectangles first without triggering a
      // lower resolution or exceeding the host packet size.
      candidates.sort((a, b) => b.score - a.score);
      for (const { tile, face, axis } of candidates) {
        if (tiles.length >= limit || tiles.length >= 384) break;
        const second: Tile = [...tile];
        const size = axis === 0 ? 2 : 3;
        tile[size] = Math.floor(tile[size] / 2);
        second[axis] += tile[size];
        second[size] -= tile[size];
        mapTile(tile, face, sx, sy);
        mapTile(second, face, sx, sy);
        tiles.push(second);
      }
    }
    const dx = screen.width / cols,
      dy = screen.height / rows;
    for (const tile of tiles) {
      tile[0] = (tile[0] + tile[2] / 2 - cols / 2) * dx;
      tile[1] = (rows / 2 - tile[1] - tile[3] / 2) * dy;
      tile[2] *= dx;
      tile[3] *= dy;
    }
    for (const tile of tiles)
      for (const i of [0, 1, 2, 3] as const) tile[i] = Math.round(tile[i] * 100000) / 100000;
    if (tiles.length > 128 && JSON.stringify(tiles).length > 60000) continue;
    return { tiles, cols, rows };
  }
}

export function validateDisplay(display: Display) {
  const { id, ticks = 4, maxTiles = 128 } = display;
  if (!id || id.length > 96 || !Number.isInteger(ticks) || ticks < 1 || ticks > 40)
    throw RangeError("Invalid display ID or lifetime");
  if (display.width > 128 || display.height > 128) throw RangeError("Display exceeds 128 blocks");
  const { right } = axes(display);
  if (!Number.isInteger(maxTiles) || maxTiles < 1 || maxTiles > 1024)
    throw RangeError("Expected 1..1024 tiles");
  return { right, ticks, maxTiles };
}

export function present(player: Player, target: RenderTarget, display: Display) {
  const { center, id } = display;
  const { right, ticks, maxTiles } = validateDisplay(display);
  const spatial = portalTiles(target, display, maxTiles);
  const { tiles, cols, rows } = spatial ?? tilesFor(target, display, maxTiles);
  renderHost(player)("player.render", { id: player.id, surface: id, center, right, tiles, ttl: ticks });
  return { width: cols, height: rows, tiles: tiles.length, spatial: !!spatial };
}
