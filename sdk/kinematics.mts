import { vec, type Vector3 } from "./game.mts";
import type { VisualVector } from "./entity-visuals.mts";
import { visualProperty } from "./visual-property.mts";

const cross = (a: Vector3, b: Vector3) =>
  vec.of(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
const unit = (v: Vector3) => vec.scale(v, 1 / vec.length(v));
const axes = [vec.of(1, 0, 0), vec.of(0, 1, 0), vec.of(0, 0, 1)] as const;
type Basis = readonly [Vector3, Vector3, Vector3];
const down = vec.of(0, -1, 0),
  front = vec.of(0, 0, -1);
const clamp = (x: number) => Math.max(-1, Math.min(1, x));
function relative(parent: Basis, child: Basis): VisualVector {
  const [x, y, z] = child,
    [a, b, c] = parent;
  const sy = clamp(-vec.dot(c, x)),
    singular = Math.abs(sy) > 1 - 1e-10;
  const rx = singular
    ? Math.atan2(-vec.dot(b, z), vec.dot(b, y))
    : Math.atan2(vec.dot(c, y), vec.dot(c, z));
  const rz = singular ? 0 : Math.atan2(vec.dot(b, x), vec.dot(a, x));
  const degrees = 180 / Math.PI;
  return [-rx * degrees, -Math.asin(sy) * degrees, rz * degrees];
}

export interface ChainTarget {
  /** Offset from the first pivot, in model pixels (+Y up, -Z forward). */
  target: Vector3;
  /** Direction toward which the chain folds, in the same frame as target. */
  pole?: Vector3;
  /** Desired end orientation. The tip stays level unless a terrain normal is supplied. */
  normal?: Vector3;
}

export interface ChainPose {
  points: Vector3[];
  rotations: VisualVector[];
  error: number;
}

/** Two links use the cosine rule. Longer chains use pole-constrained FABRIK in a 3D plane. */
export function solveChain(
  lengths: readonly number[],
  { target, pole = front, normal = axes[1] }: ChainTarget,
): ChainPose {
  if (lengths.length < 2 || lengths.some((n) => !Number.isFinite(n) || n <= 0))
    throw RangeError("Expected at least two positive link lengths");
  if (
    ![target, pole, normal].every((v) => Number.isFinite(vec.length(v))) ||
    vec.length(normal) < 1e-8 ||
    vec.length(pole) < 1e-8
  )
    throw RangeError("Invalid IK target or axis");
  const total = lengths.reduce((a, b) => a + b),
    n = lengths.length;
  const radius = vec.length(target),
    axis = radius > 1e-8 ? unit(target) : down;
  let side = cross(axis, pole);
  if (vec.length(side) < 1e-7) side = cross(axis, Math.abs(axis.y) < 0.9 ? down : front);
  side = unit(side);
  const bend = cross(side, axis);
  const longest = Math.max(...lengths),
    minimum = 2 * longest - total;
  const reach = Math.min(total, Math.max(radius, minimum, 1e-7));
  const goal = vec.scale(axis, reach);
  const root = vec.of(0, 0, 0);
  const points = [root];
  if (n === 2) {
    const [a, b] = lengths;
    const along = a * clamp((a * a + reach * reach - b * b) / (2 * a * reach));
    points.push(
      vec.add(
        vec.scale(axis, along),
        vec.scale(bend, Math.sqrt(Math.max(0, a * a - along * along))),
      ),
      goal,
    );
  } else if (radius <= minimum && minimum > 0) {
    for (const length of lengths)
      points.push(vec.add(points.at(-1)!, vec.scale(axis, length === longest ? length : -length)));
  } else if (reach >= total - 1e-7) {
    for (const length of lengths) points.push(vec.add(points.at(-1)!, vec.scale(axis, length)));
  } else {
    // Seed an arc on the pole side so a straight rest pose cannot get stuck.
    let distance = 0;
    for (const length of lengths) {
      distance += length;
      points.push(
        vec.add(
          vec.scale(goal, distance / total),
          vec.scale(bend, Math.sin((Math.PI * distance) / total) * total * 0.35),
        ),
      );
    }
    function place(i: number, j: number, length: number) {
      const delta = vec.subtract(points[i], points[j]);
      points[i] = vec.add(
        points[j],
        vec.scale(vec.length(delta) < 1e-9 ? bend : unit(delta), length),
      );
    }
    for (let iteration = 0; iteration < 48; iteration++) {
      points[n] = goal;
      for (let i = n - 1; i >= 0; i--) place(i, i + 1, lengths[i]);
      points[0] = root;
      for (let i = 1; i <= n; i++) place(i, i - 1, lengths[i - 1]);
      if (vec.distance(points[n], goal) < 1e-5) break;
    }
  }
  const rotations: VisualVector[] = [];
  let basis: Basis = axes;
  for (let i = 0; i < n; i++) {
    const y = unit(vec.subtract(points[i], points[i + 1]));
    const next: Basis = [side, y, cross(side, y)];
    rotations.push(relative(basis, next));
    basis = next;
  }
  const up = unit(normal);
  const right = unit(cross(Math.abs(up.z) < 0.999 ? front : axes[0], up));
  rotations.push(relative(basis, [right, up, cross(right, up)]));
  return { points, rotations, error: vec.distance(points[n], target) };
}

export function chain(...bones: [string, string, string, ...string[]]) {
  if (new Set(bones).size !== bones.length || bones.some((b) => !b))
    throw Error("IK requires distinct bones");
  return {
    bones,
    channels: bones.map((bone) => {
      const axis = (suffix: string) => visualProperty("ik_" + bone + "_" + suffix, 0, [-180, 180]);
      return [axis("x"), axis("y"), axis("z")] as const;
    }),
  };
}
export type JointChain = ReturnType<typeof chain>;
