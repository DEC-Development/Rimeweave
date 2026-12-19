import { vec, type Vector3, type Dimension, type EntityAccess, type Rotation } from "./game.mts";
import type { EntityLocation } from "./runtime.d.mts";

type Point = readonly [number, number, number] | Vector3;
export type Hitbox =
  | { readonly kind: "box"; readonly min: Vector3; readonly max: Vector3 }
  | { readonly kind: "sphere"; readonly center: Vector3; readonly radius: number };

export interface SpatialRay {
  readonly origin: Vector3;
  readonly direction: Vector3;
  /** Maximum distance in blocks, regardless of direction length. */
  readonly distance: number;
}

export interface SpatialTransform {
  readonly position: Vector3;
  /** Minecraft yaw and pitch in degrees. Zero faces positive Z. Roll rotates around local Z. */
  readonly yaw?: number;
  readonly pitch?: number;
  readonly roll?: number;
}

export interface SpatialHit<K extends string> {
  readonly id: K;
  readonly distance: number;
  readonly position: Vector3;
  readonly localPosition: Vector3;
}

function point(value: Point): Vector3 {
  const result = "x" in value ? vec.of(value.x, value.y, value.z) : vec.of(...value);
  if (![result.x, result.y, result.z].every(Number.isFinite)) throw Error("Invalid spatial coordinates");
  return Object.freeze(result);
}

function box(min: Point, max: Point): Hitbox {
  const a = point(min), b = point(max);
  if (a.x >= b.x || a.y >= b.y || a.z >= b.z) throw Error("Invalid hitbox bounds");
  return Object.freeze({ kind: "box", min: a, max: b });
}

function sphere(center: Point, radius: number): Hitbox {
  if (!Number.isFinite(radius) || radius <= 0) throw Error("Invalid hitbox radius");
  return Object.freeze({ kind: "sphere", center: point(center), radius });
}

function inverseRotation(transform: SpatialTransform) {
  const { yaw = 0, pitch = 0, roll = 0 } = transform;
  if (![yaw, pitch, roll].every(Number.isFinite)) throw Error("Invalid spatial rotation");
  const radians = Math.PI / 180;
  const cy = Math.cos(yaw * radians), sy = Math.sin(yaw * radians);
  const cp = Math.cos(pitch * radians), sp = Math.sin(pitch * radians);
  const cr = Math.cos(roll * radians), sr = Math.sin(roll * radians);
  // Undo yaw, pitch and then roll, in reverse order of the local-to-world transform.
  return ({ x, y, z }: Vector3) => {
    const horizontal = vec.of(cy * x + sy * z, y, -sy * x + cy * z);
    const vertical = vec.of(horizontal.x, cp * horizontal.y + sp * horizontal.z,
      -sp * horizontal.y + cp * horizontal.z);
    return vec.of(cr * vertical.x + sr * vertical.y, -sr * vertical.x + cr * vertical.y, vertical.z);
  };
}

export function intersect(shape: Hitbox, origin: Vector3, direction: Vector3, limit: number): number | undefined {
  if (shape.kind === "sphere") {
    const offset = vec.subtract(origin, shape.center);
    const c = vec.dot(offset, offset) - shape.radius ** 2;
    if (c <= 0) return 0;
    const b = vec.dot(offset, direction);
    const discriminant = b * b - c;
    if (b > 0 || discriminant < 0) return;
    const distance = -b - Math.sqrt(discriminant);
    return distance <= limit ? distance : undefined;
  }
  let near = 0, far = limit;
  for (const axis of ["x", "y", "z"] as const) {
    const d = direction[axis], o = origin[axis];
    if (Math.abs(d) < 1e-12) {
      if (o < shape.min[axis] || o > shape.max[axis]) return;
      continue;
    }
    const a = (shape.min[axis] - o) / d, b = (shape.max[axis] - o) / d;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
    if (near > far) return;
  }
  return near;
}

/** Reusable local-space colliders. Dimensions and positions are expressed in blocks. */
export function defineHitboxes<const T extends Record<string, Hitbox>>(shapes: T) {
  type Id = Extract<keyof T, string>;
  const entries = (Object.entries(shapes) as [Id, Hitbox][]).map(([id, shape]) => [
    id, shape.kind === "box" ? box(shape.min, shape.max) : sphere(shape.center, shape.radius),
  ] as const);
  return {
    /** Return every local shape overlapping a world-space sphere. Radius zero tests a point. */
    overlapSphere(center: Vector3, radius: number, transform: SpatialTransform): Id[] {
      if (!Number.isFinite(radius) || radius < 0) throw Error("Invalid spatial query radius");
      const local = inverseRotation(transform)(vec.subtract(point(center), point(transform.position)));
      return entries.filter(([, shape]) => {
        if (shape.kind === "sphere") return vec.distance(local, shape.center) <= shape.radius + radius;
        const nearest = vec.of(
          Math.max(shape.min.x, Math.min(shape.max.x, local.x)),
          Math.max(shape.min.y, Math.min(shape.max.y, local.y)),
          Math.max(shape.min.z, Math.min(shape.max.z, local.z)),
        );
        return vec.distance(local, nearest) <= radius;
      }).map(([id]) => id);
    },
    raycast(ray: SpatialRay, transform: SpatialTransform, dimension?: Pick<Dimension, "raycastBlock">): SpatialHit<Id> | undefined {
      const origin = point(ray.origin);
      const direction = vec.normalize(point(ray.direction));
      if (!vec.length(direction) || !Number.isFinite(ray.distance) || ray.distance < 0)
        throw Error("Invalid spatial ray");
      const inverse = inverseRotation(transform);
      const localOrigin = inverse(vec.subtract(origin, point(transform.position)));
      const localDirection = inverse(direction);
      // A native block ray can cap the query for entities and free-standing volumes.
      const obstruction = dimension?.raycastBlock(origin, direction, ray.distance);
      let distance = obstruction ? Math.min(ray.distance, obstruction.distance) : ray.distance;
      let result: SpatialHit<Id> | undefined;
      for (const [id, shape] of entries) {
        const hit = intersect(shape, localOrigin, localDirection, distance);
        if (hit === undefined || (result && hit >= distance)) continue;
        distance = hit;
        result = {
          id, distance,
          position: vec.add(origin, vec.scale(direction, distance)),
          localPosition: vec.add(localOrigin, vec.scale(localDirection, distance)),
        };
      }
      return result;
    },
  };
}

export const spatial = { box, sphere };

export interface MotionSnapshot {
  readonly location: EntityLocation;
  readonly rotation: Readonly<Rotation>;
  readonly velocity: Vector3;
}

type MovingEntity = Pick<EntityAccess, "position" | "dimension" | "rotation" | "velocity" | "teleport" | "isAlive">;

/** Capture and restore physical movement using the platform's real entity operations. */
export function captureMotion(entity: MovingEntity): MotionSnapshot {
  return Object.freeze({
    location: Object.freeze({ ...point(entity.position), dimension: entity.dimension.id }),
    rotation: Object.freeze({ ...entity.rotation }),
    velocity: point(entity.velocity),
  });
}

export function restoreMotion(entity: MovingEntity, snapshot: MotionSnapshot): void {
  if (!entity.isAlive) throw Error("Cannot restore motion of an unavailable entity");
  const location = { ...point(snapshot.location), dimension: snapshot.location.dimension };
  const velocity = point(snapshot.velocity);
  const rotation = snapshot.rotation;
  if (!Number.isFinite(rotation.yaw) || !Number.isFinite(rotation.pitch) || Math.abs(rotation.pitch) > 90)
    throw Error("Invalid motion snapshot rotation");
  const previous = captureMotion(entity);
  const apply = (state: MotionSnapshot) => {
    entity.teleport(state.location);
    entity.rotation = { ...state.rotation };
    entity.velocity = state.velocity;
  };
  try {
    apply({ location, rotation, velocity });
  } catch (error) {
    try { apply(previous); }
    catch (rollback) { throw new AggregateError([error, rollback], "Motion restore and rollback failed"); }
    throw error;
  }
}
