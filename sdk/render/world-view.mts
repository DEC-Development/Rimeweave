import type { Player } from "../runtime.d.mts";
import { vec, type Vector3 } from "../game.mts";
import { surfaceAxes, type Surface } from "./geometry.mts";
import { renderHost } from "./host.mts";

declare const __RIMEWEAVE_FABRIC__: boolean;
export const supportsWorldView =
  typeof __RIMEWEAVE_FABRIC__ !== "undefined" && __RIMEWEAVE_FABRIC__;

/** Position is absolute. Offset follows the interpolated client camera in world axes. */
export type WorldView = ({ position: Vector3 } | { offset: Vector3 } | { grid: SpaceGrid }) & {
  /** An oriented projection window. Its normal points into the scene. */
  window: Surface;
  /** Optional mapping from display coordinates to source image coordinates. */
  warp?: ViewWarp;
  /** Eye-space distances. Omit near to clip at the window itself. */
  near?: number;
  far?: number;
  /** Preview the mapped first-person eye at a forward crossing (grid only). */
  follow?: boolean;
};

function plane(surface: Surface) {
  const { front, up } = surfaceAxes(surface);
  return {
    center: surface.center,
    normal: front,
    up,
    width: surface.width,
    height: surface.height,
  };
}

function channel(player: Player, id: string) {
  if (!supportsWorldView) throw Error("World views require Fabric");
  if (!id || id.length > 96) throw RangeError("Invalid world view ID");
  return renderHost(player);
}

/** Bind a client world pass to a display plane. Reusing the ID replaces the binding. */
export function setWorldView(player: Player, id: string, view: WorldView, screen: Surface) {
  const eye = "position" in view ? view.position : "offset" in view ? view.offset : view.grid.min;
  const { near, far = 256 } = view;
  if (
    !eye ||
    Number("position" in view) + Number("offset" in view) + Number("grid" in view) !== 1 ||
    ![eye.x, eye.y, eye.z, far].every(Number.isFinite) ||
    far <= 0 ||
    (near !== undefined && !(near > 0 && near < far))
  )
    throw RangeError("Invalid world camera or clipping range");
  channel(player, id)("player.render", {
    id: player.id,
    worldView: id,
    screen: plane(screen),
    window: plane(view.window),
    warp: view.warp,
    ...("grid" in view
      ? { grid: view.grid }
      : "position" in view
        ? { position: eye }
        : { offset: eye }),
    near,
    far,
    follow: view.follow,
  });
}

export function clearWorldView(player: Player, id: string) {
  channel(player, id)("player.render", { id: player.id, worldView: id });
}

export interface ViewWarp {
  readonly steps: number;
  readonly fadeDistance: number;
  readonly uv: readonly number[];
}

/** Sample once in plane-local [0,1] coordinates, starting at the bottom left. */
export function sampleWarp(
  map: (u: number, v: number) => readonly [number, number],
  fadeDistance = 0,
): ViewWarp {
  if (!Number.isFinite(fadeDistance) || fadeDistance < 0)
    throw RangeError("Invalid warp fade distance");
  const steps = 32;
  const uv: number[] = [];
  for (let y = 0; y <= steps; y++) {
    for (let x = 0; x <= steps; x++) {
      const [u, v] = map(x / steps, y / steps);
      if (!(u >= 0 && u <= 1 && v >= 0 && v <= 1))
        throw RangeError("Warp coordinates must lie in [0, 1]");
      // Two unsigned 16-bit coordinates fit in one JSON integer, even with a full camera grid.
      uv.push(Math.round(u * 65535) * 65536 + Math.round(v * 65535));
    }
  }
  return { steps, fadeDistance, uv };
}

export interface SpaceGrid {
  readonly min: Vector3;
  readonly size: Vector3;
  readonly count: number;
  readonly points: readonly number[];
}

/** Sample a world-space point map once. The client interpolates the eye every frame. */
export function sampleSpace(
  map: (point: Vector3) => Vector3,
  min: Vector3,
  size: Vector3,
  count: number,
): SpaceGrid {
  if (
    !Number.isInteger(count) ||
    count < 2 ||
    count > 8 ||
    ![size.x, size.y, size.z].every((n) => Number.isFinite(n) && n > 0) ||
    ![min.x, min.y, min.z].every(Number.isFinite)
  )
    throw RangeError("Invalid sampling volume");
  const points: number[] = [];
  for (let z = 0; z < count; z++)
    for (let y = 0; y < count; y++)
      for (let x = 0; x < count; x++) {
        const p = map(
          vec.add(min, vec.scale(vec.of(x * size.x, y * size.y, z * size.z), 1 / (count - 1))),
        );
        if (![p.x, p.y, p.z].every(Number.isFinite)) throw RangeError("Invalid mapped point");
        points.push(p.x, p.y, p.z);
      }
  return { min, size, count, points };
}

/** Push a direction or velocity through the local derivative of a point map. */
export function mapVector(map: (point: Vector3) => Vector3, at: Vector3, vector: Vector3) {
  const step = 0.001 / Math.max(1, vec.length(vector));
  const delta = vec.scale(vector, step);
  return vec.scale(vec.subtract(map(vec.add(at, delta)), map(vec.subtract(at, delta))), 0.5 / step);
}

/** Plane-local rectangles in blocks, centered on x/y. */
export function drawRects(
  player: Player,
  id: string,
  surface: Surface,
  tiles: readonly (readonly [x: number, y: number, width: number, height: number, rgb: number])[],
  ttl?: number,
) {
  if (
    (ttl !== undefined && (!Number.isInteger(ttl) || ttl < 1 || ttl > 40)) ||
    tiles.length > 256 ||
    tiles.some((t) => !t.every(Number.isFinite) || t[2] <= 0 || t[3] <= 0)
  )
    throw RangeError("Invalid rectangles");
  channel(player, id)("player.render", {
    id: player.id,
    surface: id,
    center: surface.center,
    right: surfaceAxes(surface).right,
    up: surfaceAxes(surface).up,
    tiles,
    ttl: ttl ?? -1,
  });
}
export function clearSurface(player: Player, id: string) {
  channel(player, id)("player.render", { id: player.id, surface: id, ttl: 0 });
}
