import {
  At,
  Image,
  Stack,
  Text,
  When,
  type Color,
  type HudDefinition,
  type HudNode,
  type UiAnimation,
} from "./index.mts";
import { Composition } from "./composition.mts";
import { layoutHud, resolveHud, type HudDraw } from "./layout.mts";
import {
  PatternGrid,
  drawPattern,
  patternMiddle,
  patternPoints,
  type PatternState,
} from "./pattern.mts";

export type PatternDot = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
export type DotState = { readonly id: PatternDot; readonly selected: boolean };
export interface DragPathOptions {
  readonly sequence: readonly [PatternDot, ...PatternDot[]];
  /** Rendered once for each of the two states of every dot. */
  readonly dot: (state: DotState) => HudNode;
  readonly line: { readonly color: Color; readonly width: number };
  readonly spacing?: number;
  readonly radius?: number;
}
type PathLayout = Omit<DragPathOptions, "dot" | "spacing" | "radius"> & {
  spacing: number;
  radius: number;
  dots: { idle: HudNode; selected: HudNode }[];
};
export type ScreenComponent =
  | { kind: "press"; pressed: HudNode }
  | { kind: "animation"; animation: UiAnimation }
  | { kind: "path"; options: PathLayout };
interface ScreenHeader {
  readonly id: string;
  readonly title: string;
}

export type ScreenOptions = ScreenHeader &
  (
    | { render(): HudNode; readonly body?: never }
    | { readonly body: HudNode; readonly render?: never }
  );
export type ScreenState = PatternState & { held: number; unlocked: boolean; failed: boolean };
type Position = { x: number; y: number };
type Face = { draw: HudDraw[]; animation?: UiAnimation };
type Widget = Position & { width: number; height: number; idle: Face; pressed?: Face };
export interface ScreenLayout extends ScreenHeader {
  width: number;
  height: number;
  widgets: Widget[];
  grid?: Position & PathLayout;
}

/** Keep the hit rectangle fixed while the pointer is captured. */
export function Pressable(child: HudNode, options: { pressed: HudNode }): HudNode {
  return {
    ...Stack([child], {
      width: Math.max(child.width, options.pressed.width),
      height: Math.max(child.height, options.pressed.height),
    }),
    interaction: { kind: "press", pressed: options.pressed },
  };
}
export function Animated(child: HudNode, animation: UiAnimation): HudNode {
  return { ...Stack([child]), interaction: { kind: "animation", animation } };
}
export function DragPath(options: DragPathOptions): HudNode {
  const { sequence, dot, line, spacing = 36, radius = 11 } = options;
  if (typeof dot !== "function") throw Error("DragPath requires a dot({ id, selected }) renderer");
  if (spacing > 682) throw Error("DragPath exceeds the maximum screen size");
  const points = patternPoints({ spacing, radius });
  if (
    !line ||
    !/^#[a-f0-9]{6}([a-f0-9]{2})?$/i.test(line.color) ||
    !Number.isInteger(line.width) ||
    line.width < 1 ||
    line.width > spacing
  )
    throw Error(
      "DragPath line needs a hex color and an integer width between 1 and the dot spacing",
    );
  if (
    !sequence.length ||
    sequence.some((n) => !Number.isInteger(n) || n < 1 || n > 9) ||
    new Set(sequence).size !== sequence.length
  )
    throw Error("Pattern needs distinct dots from 1 to 9");
  for (let i = 1; i < sequence.length; i++) {
    const via = patternMiddle(sequence[i - 1], sequence[i]);
    if (via && !sequence.slice(0, i).some((id) => id === via))
      throw Error("Pattern must include skipped dot " + via);
  }
  const dots = points.map(({ id }) => {
    function render(selected: boolean) {
      const node = dot({ id: id as PatternDot, selected });
      if (!node || node.width > spacing || node.height > spacing)
        throw Error("DragPath dot " + id + " must fit within its spacing");
      return node;
    }
    return { idle: render(false), selected: render(true) };
  });
  const size = spacing * 3 + 1;
  return {
    ...Stack([], { width: size, height: size }),
    interaction: { kind: "path", options: { sequence, spacing, radius, line, dots } },
  };
}

export function strokeSprite(dx: number, dy: number, line: DragPathOptions["line"]) {
  const pad = Math.floor(line.width / 2);
  const width = dx + 1 + 2 * pad,
    height = Math.abs(dy) + 1 + 2 * pad;
  const color = line.color.slice(1).toLowerCase();
  const texture = `textures/rimeweave/strokes/${color}_${line.width}_${dx}_${dy}` as const;
  return { texture, width, height };
}

const staticHud = (root: HudNode): HudDefinition => ({
  id: "face",
  anchor: "center",
  state: {},
  root,
});
export function screenFace(node: HudNode): Face {
  const effect = node.interaction;
  const layout = layoutHud(staticHud(node), {}, (child) => {
    if (child.interaction && child.interaction.kind !== "animation")
      throw Error("Place separate controls beside a button or animation, not inside its face");
    return false;
  });
  return {
    draw: resolveHud(layout, {}).draw.map(({ animation, ...item }) =>
      animation && !(effect?.kind === "animation" && animation === effect.animation)
        ? { ...item, animation }
        : item,
    ),
    animation: effect?.kind === "animation" ? effect.animation : undefined,
  };
}
function arrange({ id, title, body }: ScreenHeader & { body: HudNode }) {
  if (!/^[a-z][a-z0-9_]{0,31}$/.test(id) || !title || /[\x00-\x1f§]/.test(title))
    throw Error("Invalid screen options");
  const screen: ScreenLayout = {
    id,
    title,
    width: body.width,
    height: body.height,
    widgets: [],
  };
  const locations = new Map<HudNode, number[]>();
  const base = layoutHud(staticHud(body), {}, (node, x, y) => {
    if (node.visible === false) return true;
    const component = node.interaction;
    if (!component) return false;
    if (component.kind === "path") {
      if (screen.grid) throw Error("Only one drag path can capture a stroke on a screen");
      screen.grid = {
        ...component.options,
        x,
        y,
      };
    } else {
      const button = component.kind === "press";
      const idle = button && node.kind === "stack" ? node.children[0] : node;
      if (button) locations.set(node, [...(locations.get(node) ?? []), screen.widgets.length]);
      screen.widgets.push({
        x,
        y,
        width: node.width,
        height: node.height,
        idle: screenFace(idle),
        pressed: button ? screenFace(component.pressed) : undefined,
      });
    }
    return true;
  });
  const draw = resolveHud(base, {}).draw;
  if (draw.length)
    screen.widgets.push({ x: 0, y: 0, width: body.width, height: body.height, idle: { draw } });
  return { screen, locations };
}

export type ScreenDefinition = HudDefinition<ScreenState> & { readonly screen: ScreenLayout };

export function defineScreen(options: ScreenOptions): ScreenDefinition {
  const body = options.render ? new Composition().render(0, options.render) : options.body;
  const { screen, locations } = arrange({ ...options, body });
  const { grid, widgets } = screen;
  return {
    id: options.id,
    screen,
    anchor: "center",
    state: { x: 0, y: 0, held: -1, pressed: false, path: [], unlocked: false, failed: false },
    onPointer(state, event) {
      if (event.type === "cancel")
        return { ...state, held: -1, pressed: false, path: [], unlocked: false, failed: false };
      if (event.type === "down") {
        const held = widgets.findIndex(
          (w) =>
            w.pressed &&
            event.x >= w.x &&
            event.x < w.x + w.width &&
            event.y >= w.y &&
            event.y < w.y + w.height,
        );
        if (held >= 0) return { ...state, held };
        if (
          !grid ||
          event.x < grid.x ||
          event.y < grid.y ||
          event.x >= grid.x + grid.spacing * 3 + 1 ||
          event.y >= grid.y + grid.spacing * 3 + 1
        )
          return { ...state, held: -1 };
      }
      if (state.held >= 0 && event.type !== "down")
        return { ...state, held: event.type === "up" ? -1 : state.held };
      if (!grid || (!state.pressed && event.type !== "down")) return { ...state };
      const next = drawPattern(state, { ...event, x: event.x - grid.x, y: event.y - grid.y }, grid);
      const submit = event.type === "up";
      const matches =
        submit &&
        next.path.length === grid.sequence.length &&
        next.path.every((id, i) => id === grid.sequence[i]);
      return { ...next, held: -1, unlocked: matches, failed: submit && !matches };
    },
    render(state) {
      const counts = new Map<HudNode, number>();
      function render(node: HudNode): HudNode {
        if (node.visible === false) return node;
        const part = node.interaction;
        if (part?.kind === "path" && grid) {
          return PatternGrid(state, {
            ...grid,
            link(dx, dy) {
              const { texture, width, height } = strokeSprite(dx, dy, grid.line);
              return Image(`${texture}.png`, width, height);
            },
            dot(id, active) {
              const { idle, selected } = grid.dots[id - 1];
              const w = Math.max(idle.width, selected.width),
                h = Math.max(idle.height, selected.height);
              const center = (child: HudNode) =>
                child.width === w && child.height === h
                  ? child
                  : At(
                      Math.floor(w / 2) - Math.floor(child.width / 2),
                      Math.floor(h / 2) - Math.floor(child.height / 2),
                      child,
                    );
              return When(active, center(selected), center(idle));
            },
          });
        }
        if (part?.kind === "press" && node.kind === "stack") {
          const i = counts.get(node) ?? 0;
          counts.set(node, i + 1);
          return When(state.held === locations.get(node)![i], part.pressed, node.children[0]);
        }
        return "children" in node ? { ...node, children: node.children.map(render) } : node;
      }
      const caption = state.unlocked
        ? "已解锁"
        : state.failed
          ? "图案错误，重新画"
          : state.pressed
            ? "松开提交"
            : screen.title;
      return Stack(
        [
          render(body),
          At(
            0,
            screen.height + 2,
            Text(caption, { width: screen.width, height: 14, align: "center" }),
          ),
        ],
        { background: "#091b2bed" },
      );
    },
  };
}
