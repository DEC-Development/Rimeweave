import { vec, type Vector3 } from "../game.mts";
import { surfaceAxes, type Surface } from "./geometry.mts";

export interface PortalCrossing {
  /** Projected end of the movement segment, including the distance past the plane. */
  readonly position: Vector3;
  /** Position of the intersection relative to the centre of the opening. */
  readonly horizontal: number;
  readonly vertical: number;
  /** Transform a velocity or a look vector without translating it. */
  transform(vector: Vector3): Vector3;
}

/** Use the same handedness as portalCamera. Only front-to-back segments cross. */
export function crossing(
  entrance: Surface,
  exit: Pick<Surface, "center" | "normal">,
  from: Vector3,
  to: Vector3,
): PortalCrossing | undefined {
  const hit = intersectSurface(entrance, from, to);
  if (!hit) return;
  const { point, direction: transform } = surfaceTransform(entrance, { ...entrance, ...exit });
  return {
    position: point(to),
    horizontal: hit.horizontal,
    vertical: hit.vertical,
    transform,
  };
}

/** Front-to-back intersection, independent of any destination or entity. */
export function intersectSurface(entrance: Surface, from: Vector3, to: Vector3) {
  const { front, right, up } = surfaceAxes(entrance);
  const a = vec.subtract(from, entrance.center);
  const b = vec.subtract(to, entrance.center);
  const start = vec.dot(a, front),
    end = vec.dot(b, front);
  if (start <= 0 || end > 0) return;
  const t = start / (start - end);
  const hit = vec.add(a, vec.scale(vec.subtract(b, a), t));
  const horizontal = vec.dot(hit, right);
  const vertical = vec.dot(hit, up);
  if (Math.abs(horizontal) > entrance.width / 2 || Math.abs(vertical) > entrance.height / 2) return;
  return { t, position: vec.add(entrance.center, hit), horizontal, vertical };
}

/** Rotate vectors without changing speed. Map points through the two local coordinate systems. */
export function surfaceTransform(from: Surface, to: Surface, depthScale = 1) {
  if (!Number.isFinite(depthScale) || depthScale <= 0) throw RangeError("Invalid depth scale");
  const a = surfaceAxes(from),
    b = surfaceAxes(to);
  function project(v: Vector3, x: number, y: number, z: number) {
    return vec.add(
      vec.scale(b.right, -vec.dot(v, a.right) * x),
      vec.add(vec.scale(b.up, vec.dot(v, a.up) * y), vec.scale(b.front, -vec.dot(v, a.front) * z)),
    );
  }
  return {
    direction: (v: Vector3) => project(v, 1, 1, 1),
    point: (p: Vector3) =>
      vec.add(
        to.center,
        project(
          vec.subtract(p, from.center),
          to.width / from.width,
          to.height / from.height,
          depthScale,
        ),
      ),
  };
}
