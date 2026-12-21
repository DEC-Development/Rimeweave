import { vec, type Vector3 } from "./game.mts";
import type { EntityVisuals, VisualProperty } from "./visual-property.mts";
import type { JointChain } from "./kinematics.mts";

const degrees = 180 / Math.PI;

/** Follow the recorded head path with rigid links pointing along model +Z. One trail per actor. */
export function createMotionTrail(lengths: readonly number[]) {
  return solveTrail(lengths);
}

type Angles = readonly [number, number];

function solveTrail(lengths: readonly number[], previous?: Angles[], tolerance = 0) {
  const links = [...lengths];
  if (!links.length || links.some(n => !Number.isFinite(n) || n <= 0))
    throw RangeError("Expected positive trail lengths");

  const path: Vector3[] = [];
  let yaw = 0;

  function record(point: Vector3) {
    if (!Number.isFinite(vec.length(point))) throw RangeError("Invalid trail position");
    if (path.length && !vec.distance(path[0], point)) return;
    path.unshift(vec.of(point.x, point.y, point.z));
    // Bound history even when circling inside a single link radius.
    if (path.length > 2048) path.pop();
  }

  function advance(head: Vector3) {
    record(head);
    const points = [path[0]];
    let cursor = 1;
    for (const length of links) {
      const center = points[points.length - 1];
      let start = center;
      // First sphere exit in chronological order, even at self-intersections.
      while (cursor < path.length && vec.distance(center, path[cursor]) < length)
        start = path[cursor++];
      const end = path[cursor];
      const direction = end ? vec.normalize(vec.subtract(end, start))
        : path.length > 1 ? vec.normalize(vec.subtract(path.at(-1)!, path.at(-2)!))
        : vec.of(0, 0, -1);
      const offset = vec.subtract(start, center);
      const b = vec.dot(offset, direction);
      const distance = Math.sqrt(Math.max(0, b*b + length*length - vec.dot(offset, offset))) - b;
      points.push(vec.add(start, vec.scale(direction, distance)));
    }
    path.length = Math.min(path.length, cursor + 1);

    // Reflect world Z into model space. Carry the parent basis along the spine.
    const back = vec.subtract(points[1], head);
    if (Math.hypot(back.x, back.z) > 1e-8) yaw = Math.atan2(back.x, -back.z);
    let right = vec.of(Math.cos(yaw), 0, -Math.sin(yaw));
    let up = vec.of(0, 1, 0);
    let rear = vec.of(Math.sin(yaw), 0, Math.cos(yaw));
    let joint = head;
    const rotations = links.map((length, i) => {
      const delta = vec.subtract(points[i + 1], joint);
      const next = vec.normalize(vec.of(delta.x, delta.y, -delta.z));
      const x = vec.dot(right, next), y = vec.dot(up, next), z = vec.dot(rear, next);
      const horizontal = Math.hypot(x, z);
      let turn = horizontal < 1e-10 ? 0 : Math.atan2(x, z);
      let pitch = Math.atan2(y, horizontal);
      const last = previous?.[i];
      // Compare endpoints in the transmitted parent's frame. A dot product
      // gives squared distance without building a world point per candidate.
      let angles: Angles = [pitch * degrees, -turn * degrees];
      if (last && tolerance > 0) {
        const p = last[0] / degrees, t = -last[1] / degrees;
        const distance = vec.length(delta);
        const threshold = distance === 0 ? -1 :
          (distance*distance + length*length - tolerance*tolerance) / (2*length*distance);
        const projected = x*Math.sin(t) + z*Math.cos(t);
        const rise = y*Math.sin(p), flat = Math.cos(p);
        if (rise + flat*projected >= threshold) angles = last;
        else if (rise + flat*horizontal >= threshold) angles = [last[0], angles[1]];
        else if (y*y + horizontal*projected >= threshold) angles = [angles[0], last[1]];
        pitch = angles[0] / degrees;
        turn = -angles[1] / degrees;
      }
      const sin = Math.sin(turn), cos = Math.cos(turn);
      const oldRight = right;
      right = vec.subtract(vec.scale(right, cos), vec.scale(rear, sin));
      if (last) {
        const tilted = vec.add(vec.scale(oldRight, sin), vec.scale(rear, cos));
        rear = vec.add(vec.scale(tilted, Math.cos(pitch)), vec.scale(up, Math.sin(pitch)));
        joint = vec.of(joint.x+length*rear.x, joint.y+length*rear.y, joint.z-length*rear.z);
      } else {
        rear = next;
        joint = points[i+1];
      }
      up = vec.of(rear.y*right.z - rear.z*right.y, rear.z*right.x - rear.x*right.z, rear.x*right.y - rear.y*right.x);
      return angles;
    });
    return { points, rotations, yaw: yaw * degrees };
  }

  return { record, advance };
}

/** Length and maximum joint displacement are in blocks. Bind once per entity. */
export function bindTrail(spine: JointChain, entity: { readonly visuals: EntityVisuals },
  length: number | readonly number[], tolerance = 1 / 32) {
  const lengths = typeof length === "number" ? spine.bones.map(() => length) : length;
  if (lengths.length !== spine.bones.length || !Number.isFinite(tolerance) || tolerance < 0)
    throw RangeError("Invalid trail lengths or tolerance");
  const previous: Angles[] = [];
  const trail = solveTrail(lengths, tolerance ? previous : undefined, tolerance);
  const visuals = entity.visuals;
  const patch = new Map<VisualProperty<number>, number>();
  function follow(head: Vector3) {
    const pose = trail.advance(head);
    patch.clear();
    pose.rotations.forEach(([pitch, turn], i) => {
      const [x, y] = spine.channels[i];
      if (previous[i]?.[0] !== pitch) patch.set(x, pitch);
      if (previous[i]?.[1] !== turn) patch.set(y, turn);
    });
    if (patch.size) {
      visuals.apply(patch);
      pose.rotations.forEach(([p,t],i) => { previous[i] = [p,t]; });
    }
    return pose;
  }
  return { record: trail.record, follow };
}
