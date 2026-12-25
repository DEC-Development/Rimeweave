import type { Player } from "../runtime.d.mts";
import { vec, type Vector3 } from "../game.mts";
import { surfaceAxes, type Surface } from "./geometry.mts";
import { renderContext, renderHost } from "./host.mts";

declare const __RIMEWEAVE_FABRIC__: boolean;
export let supportsWorldView = typeof __RIMEWEAVE_FABRIC__ !== "undefined" && __RIMEWEAVE_FABRIC__;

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

type ViewBackend = { set: typeof setWorldView; clear: typeof clearWorldView };
let backend: ViewBackend | undefined;
/** Install the entity renderer before importing gameplay modules. */
export function installWorldViews(renderer: ViewBackend) {
  backend = renderer;
  supportsWorldView = true;
}
const renewals = new Map<string, number>();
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
export function setWorldView(player: Player, id: string, view: WorldView, screen: Surface): void {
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
  if (backend) return backend.set(player, id, view, screen);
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

export function clearWorldView(player: Player, id: string): void {
  if (backend) return backend.clear(player, id);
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
  if (backend) {
    clearSurface(player, id);
    const { clock, getPlayer } = renderContext(player),
      dimension = player.dimension.id;
    const { right, up } = surfaceAxes(surface);
    const oriented = tiles.map(([x, y, w, h, color]) => {
      const p = vec.add(vec.scale(right, x), vec.scale(up, y));
      return [
        p.x,
        p.y,
        w,
        h,
        color,
        null,
        null,
        0,
        0,
        1,
        1,
        -p.z,
        right.x,
        right.y,
        right.z,
        up.x,
        up.y,
        up.z,
      ];
    });
    const send = () => {
      const live = getPlayer(player.id);
      if (!live || live.dimension.id !== dimension) {
        clearSurface(player, id);
        return;
      }
      if (vec.distance(live.position, surface.center) < 48)
        channel(live, id)("player.render", {
          id: player.id,
          surface: id,
          center: surface.center,
          right: vec.of(1, 0, 0),
          tiles: oriented,
          ttl: ttl ?? 4,
        });
    };
    if (ttl === undefined) renewals.set(player.id + ":" + id, clock.runInterval(send, 4));
    send();
    return;
  }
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
  if (backend) {
    const key = player.id + ":" + id,
      handle = renewals.get(key);
    if (handle !== undefined) renderContext(player).clock.clearRun(handle);
    renewals.delete(key);
    return;
  }
  channel(player, id)("player.render", { id: player.id, surface: id, ttl: 0 });
}
