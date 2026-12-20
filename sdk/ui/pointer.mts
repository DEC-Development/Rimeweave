export type HudPoint = { readonly x: number; readonly y: number };
export type HudPointerEvent =
  (HudPoint & { readonly type: "down" | "move" | "up" }) | { readonly type: "cancel" };

type Rotation = { readonly yaw: number; readonly pitch: number };
type LookOptions = { width: number; height: number; sensitivity?: number };

/** One relative cursor per player. Aim calibrates on the first sample. */
export function createLookPointer({ width, height, sensitivity = 2 }: LookOptions) {
  if (
    ![width, height].every((n) => Number.isInteger(n) && n > 0) ||
    !Number.isFinite(sensitivity) ||
    sensitivity <= 0
  )
    throw Error("Invalid look pointer bounds or sensitivity");
  let previous: Rotation | undefined;
  let x = (width - 1) / 2,
    y = (height - 1) / 2;
  let pressed = false;
  return (rotation: Rotation, down: boolean): HudPointerEvent | undefined => {
    const { yaw, pitch } = rotation;
    if (!Number.isFinite(yaw) || !Number.isFinite(pitch)) throw Error("Invalid pointer rotation");
    const last = previous;
    previous = { yaw, pitch };
    const oldX = Math.round(x),
      oldY = Math.round(y);
    if (last) {
      const delta = yaw - last.yaw;
      x = Math.max(
        0,
        Math.min(width - 1, x + (delta - 360 * Math.round(delta / 360)) * sensitivity),
      );
      y = Math.max(0, Math.min(height - 1, y + (pitch - last.pitch) * sensitivity));
      if (pressed === down && oldX === Math.round(x) && oldY === Math.round(y)) return;
    }
    const type = pressed === down ? "move" : down ? "down" : "up";
    pressed = down;
    return { type, x: Math.round(x), y: Math.round(y) };
  };
}

/** All circular targets touched by the stroke, in order of entry, including a stationary press. */
export function tracePoints<T extends HudPoint>(
  points: readonly T[],
  from: HudPoint,
  to: HudPoint,
  radius: number,
): T[] {
  if (!Number.isFinite(radius) || radius <= 0) throw Error("Invalid hit radius");
  const dx = to.x - from.x,
    dy = to.y - from.y;
  const length2 = dx * dx + dy * dy;
  const hits: { point: T; time: number }[] = [];
  for (const point of points) {
    const x = point.x - from.x,
      y = point.y - from.y;
    const distance = x * x + y * y - radius * radius;
    if (distance <= 0) {
      hits.push({ point, time: 0 });
      continue;
    }
    const projection = dx * x + dy * y;
    const discriminant = projection * projection - length2 * distance;
    if (projection <= 0 || discriminant < 0) continue;
    const time = (projection - Math.sqrt(discriminant)) / length2;
    if (time <= 1) hits.push({ point, time });
  }
  return hits.sort((a, b) => a.time - b.time).map((hit) => hit.point);
}
