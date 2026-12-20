import { At, Column, Rect, Row, Stack, Visible, type Color, type HudNode } from "./index.mts";
import { tracePoints, type HudPoint, type HudPointerEvent } from "./pointer.mts";

export type PatternState = { x: number; y: number; pressed: boolean; path: number[] };
export type PatternOptions = { spacing: number; radius: number };

export function patternPoints({ spacing, radius }: PatternOptions) {
  if (!Number.isInteger(spacing) || spacing % 2 || !(radius > 0 && radius < spacing / 2))
    throw Error("Pattern spacing must be even and larger than the hit diameter");
  return Array.from({ length: 9 }, (_, i) => ({
    id: i + 1,
    x: ((i % 3) + 0.5) * spacing,
    y: (Math.floor(i / 3) + 0.5) * spacing,
  }));
}

// A straight jump over the middle dot always travels along two short edges.
export function patternMiddle(a: number, b: number) {
  const columnDistance = Math.abs(((a - 1) % 3) - ((b - 1) % 3));
  const rowDistance = Math.abs(Math.floor((a - 1) / 3) - Math.floor((b - 1) / 3));
  if (columnDistance === 1 || rowDistance === 1 || a === b) return;
  return (a + b) / 2;
}

/** Row-major dots 1..9. Leave the finished path visible until a new press or cancellation. */
export function drawPattern(
  state: Readonly<PatternState>,
  event: HudPointerEvent,
  options: PatternOptions,
): PatternState {
  if (event.type === "cancel") return { x: state.x, y: state.y, pressed: false, path: [] };
  const { x, y } = event;
  const start = event.type === "down";
  const path = start ? [] : [...state.path];
  if (start || state.pressed) {
    for (const { id } of tracePoints(patternPoints(options), start ? event : state, event, options.radius)) {
      if (path.includes(id)) continue;
      const last = path[path.length - 1];
      const via = last && patternMiddle(last, id);
      if (via && !path.includes(via)) path.push(via);
      path.push(id);
    }
  }
  return { x, y, path, pressed: start || (state.pressed && event.type === "move") };
}

type PatternStyle = PatternOptions & {
  dot: (id: number, selected: boolean) => HudNode;
  /** Draw within the bounding box of two dot centres. dy can be negative. */
  link: (dx: number, dy: number) => HudNode;
};

/** Fixed slots keep the packet layout stable even on clients without a canvas. */
export function PatternGrid({ path }: Pick<PatternState, "path">, style: PatternStyle): HudNode {
  const points = patternPoints(style);
  const links = new Set<number>();
  const edge = (a: number, b: number) => Math.min(a, b) * 10 + Math.max(a, b);
  const connect = (a: number, b: number) => links.add(edge(a, b));
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i],
      via = patternMiddle(a, b);
    if (via) {
      connect(a, via);
      connect(via, b);
    } else connect(a, b);
  }
  const children: HudNode[] = [];
  for (const a of points)
    for (const b of points) {
      if (a.id >= b.id || patternMiddle(a.id, b.id)) continue;
      const line = style.link(Math.abs(b.x - a.x), a.x > b.x ? a.y - b.y : b.y - a.y);
      const x = Math.floor((a.x + b.x - line.width + 1) / 2);
      const y = Math.floor((a.y + b.y - line.height + 1) / 2);
      children.push(At(x, y, Visible(links.has(edge(a.id, b.id)), line)));
    }
  for (const { id, x, y } of points) {
    const dot = style.dot(id, path.includes(id));
    children.push(At(x - Math.floor(dot.width / 2), y - Math.floor(dot.height / 2), dot));
  }
  const size = style.spacing * 3 + 1;
  return Stack(children, { width: size, height: size });
}

/** Two independently positioned guides cost rows + columns slots. */
export function Crosshair(
  point: HudPoint,
  options: { width: number; height: number; step: number; color: Color },
): HudNode {
  const { width, height, step, color } = options;
  if (![width, height, step].every((n) => Number.isInteger(n) && n > 0))
    throw Error("Invalid crosshair dimensions");
  function axis(value: number, size: number, line: HudNode) {
    const count = Math.ceil(size / step);
    const index = Math.min(count - 1, Math.max(0, Math.round(value / step)));
    return Array.from({ length: count }, (_, i) => Visible(i === index, line));
  }
  return Stack(
    [
      Row(axis(point.x, width, Rect(color, 1, height)), { gap: step - 1 }),
      Column(axis(point.y, height, Rect(color, width, 1)), { gap: step - 1 }),
    ],
    { width, height },
  );
}
