import { vec, type Vector3 } from "../game.mts";
import { axes, cross, type Surface } from "./geometry.mts";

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
  const { front, right } = axes(entrance);
  const a = vec.subtract(from, entrance.center);
  const b = vec.subtract(to, entrance.center);
  const start = vec.dot(a, front),
    end = vec.dot(b, front);
  if (start <= 0 || end > 0) return;
  const hit = vec.add(a, vec.scale(vec.subtract(b, a), start / (start - end)));
  const horizontal = vec.dot(hit, right);
  if (Math.abs(horizontal) > entrance.width / 2 || Math.abs(hit.y) > entrance.height / 2) return;
  const forward = axes({ ...entrance, ...exit }).front;
  const side = cross(forward, vec.of(0, 1, 0));
  function transform(v: Vector3) {
    const lateral = vec.scale(side, vec.dot(v, right));
    const depth = vec.scale(forward, -vec.dot(v, front));
    return vec.of(lateral.x + depth.x, v.y, lateral.z + depth.z);
  }
  return { position: vec.add(exit.center, transform(b)), horizontal, vertical: hit.y, transform };
}
