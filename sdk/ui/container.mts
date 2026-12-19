import { assertHudGeometry, hudGeometrySignature, layoutHud, progressLevel, valueOf, type HudLayout } from "./layout.mts";
import type { HudDefinition, HudNode, HudState } from "./index.mts";
import type { UiAnimation } from "./animation.mts";

export interface ContainerSlot {
  readonly index: number;
  /** Accessible name used by platforms with native flow layouts. */
  readonly label?: string;
  /** Position in the container's storage area, in logical pixels. */
  readonly x: number;
  readonly y: number;
}

/** Custom presentation of a native block container. Slots retain native item behavior. */
export interface ContainerScreen<S extends HudState = HudState> {
  /** Defaults for the subset of block data read by render. */
  readonly state?: S;
  render?(state: Readonly<S>): HudNode;
  /** Defaults to the authored grid. Only explicit "flow" requests native DDUI widgets. */
  readonly bedrockLayout?: "grid" | "flow";
  readonly slots: readonly ContainerSlot[];
  readonly decoration?: HudNode;
  readonly animation?: UiAnimation;
}

export function Slot(index: number, x: number, y: number, label?: string): ContainerSlot {
  return { index, x, y, ...(label ? { label } : {}) };
}

export function SlotGrid(
  rows: number,
  columns = 9,
  offset: readonly [number, number] = [0, 0],
  gap = 18,
): ContainerSlot[] {
  if (
    !Number.isInteger(rows) ||
    !Number.isInteger(columns) ||
    rows < 1 ||
    columns < 1 ||
    rows * columns > 54
  )
    throw Error("Invalid container slot grid");
  return Array.from({ length: rows * columns }, (_, index) =>
    Slot(index, offset[0] + (index % columns) * gap, offset[1] + Math.floor(index / columns) * gap),
  );
}

export function defineContainerScreen<S extends HudState>(
  screen: ContainerScreen<S>,
): ContainerScreen<S> {
  return screen;
}

export function screenHud(screen: ContainerScreen): HudDefinition {
  return { id: "container", anchor: "center", state: screen.state ?? {}, root: screen.decoration, render: screen.render };
}

// Each primitive keeps one stable index, even when hidden. Geometry stays in the pack.
export function screenValues(layout: HudLayout, state: HudState): string[] {
  const values = layout.primitives.map(p => {
    if (!p.visible.every(v => valueOf(v, state))) return "";
    if (p.kind === "text") return p.prefix + String(valueOf(p.text, state)) + p.suffix;
    if (p.kind === "progress") return String(progressLevel(p, state));
    return "+";
  });
  if (JSON.stringify(values).length > 512) throw Error("Container display exceeds 512 UTF-16 units");
  return values;
}

export function screenRenderer(screen: ContainerScreen) {
  const hud = screenHud(screen);
  const signature = hudGeometrySignature(layoutHud(hud));
  return (data: HudState) => {
    const state = Object.fromEntries(Object.keys(hud.state).map(key => [key, data[key]]));
    const layout = layoutHud(hud, state);
    assertHudGeometry(layout, signature);
    return screenValues(layout, state);
  };
}
