import { vec, type Vector3 } from "./game.mts";

const degrees = 180 / Math.PI;

/** Follow the recorded head path with rigid links pointing along model +Z. One trail per actor. */
export function createMotionTrail(lengths: readonly number[]) {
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
    const rotations = links.map((_, i) => {
      const delta = vec.subtract(points[i + 1], points[i]);
      const next = vec.normalize(vec.of(delta.x, delta.y, -delta.z));
      const x = vec.dot(right, next), y = vec.dot(up, next), z = vec.dot(rear, next);
      const horizontal = Math.hypot(x, z);
      const turn = horizontal < 1e-10 ? 0 : Math.atan2(x, z);
      const pitch = Math.atan2(y, horizontal);
      right = vec.subtract(vec.scale(right, Math.cos(turn)), vec.scale(rear, Math.sin(turn)));
      rear = next;
      up = vec.of(rear.y*right.z - rear.z*right.y, rear.z*right.x - rear.x*right.z, rear.x*right.y - rear.y*right.x);
      return [pitch * degrees, -turn * degrees] as const;
    });
    return { points, rotations, yaw: yaw * degrees };
  }

  return { record, advance };
}
