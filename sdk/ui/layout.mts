import type { HudDefinition, HudNode, HudState, HudValue, Value, Anchor, Color, HudPointerEvent } from "./index.mts";
import { Composition, type ClipRegion } from "./composition.mts";
import type { UiAnimation } from "./animation.mts";
export const progressSteps = 20;
type Rect = { clip?: ClipRegion; opacity?: number; x: number; y: number; width: number; height: number; animation?:UiAnimation };
type Visibility = readonly Value<HudState, boolean>[];
export type HudPrimitive = Rect & { visible: Visibility } & (
    | { kind: "rect"; color: Color }
    | { kind: "image"; texture: string }
    | {
        kind: "text";
        text: Value<HudState, string | number>;
        prefix: string;
        suffix: string;
        color: Color;
        shadow: boolean;
        align: "left" | "center" | "right";
      }
    | {
        kind: "progress";
        value: Value<HudState, number>;
        max: Value<HudState, number>;
        color: Color;
        background: Color;
      }
  );
export interface HudLayout {
  id: string;
  anchor: Anchor;
  offset: readonly [number, number];
  width: number;
  height: number;
  primitives: HudPrimitive[];
  composed: boolean;
  animation?: UiAnimation;
}
export type HudDraw = Rect &
  (
    | { kind: "rect"; color: Color }
    | { kind: "image"; texture: string }
    | {
        kind: "text";
        text: string;
        color: Color;
        shadow: boolean;
        align: "left" | "center" | "right";
      }
  );
export interface HudFrame {
  id: string;
  anchor: Anchor;
  offset: readonly [number, number];
  width: number;
  height: number;
  draw: HudDraw[];
  animation?: UiAnimation;
}
export function valueOf<T>(value: T | { readonly field: string }, state: HudState): T {
  return typeof value === "object" && value !== null && "field" in value
    ? (state[value.field] as T)
    : (value as T);
}
export function materializeHud(
  definition: HudDefinition,
  state: HudState = definition.state,
  composition = new Composition(), ticks = 0,
): HudNode {
  const root = definition.render
    ? composition.render(ticks, () => definition.render!(Object.freeze(structuredCloneState(state))))
    : definition.root;
  if (!root) throw Error("HUD needs root or render");
  return root;
}
export function layoutHud(
  definition: HudDefinition,
  state: HudState = definition.state,
  collect?: (node: HudNode, x: number, y: number) => boolean,
  composition?: Composition, ticks = 0,
): HudLayout {
  const root = materializeHud(definition, state, composition, ticks);
  const primitives: HudPrimitive[] = [];
  function visit(node: HudNode, x: number, y: number, inherited: Visibility, parentAnimation?:UiAnimation, parentOpacity?: number) {
    if (collect?.(node, x, y)) return;
    const visible = node.visible === undefined ? inherited : [...inherited, node.visible];
    const animation = node.interaction?.kind === 'animation' ? node.interaction.animation : parentAnimation;
    const opacity = node.opacity === undefined ? parentOpacity : node.opacity * (parentOpacity ?? 1);
    const bounds = { x, y, ...(opacity === undefined ? {} : {opacity}), ...(node.clip ? {clip:node.clip} : {}), width: node.width, height: node.height, visible, ...(animation ? { animation } : {}) };
    switch (node.kind) {
      case "row":
      case "column":
      case "stack": {
        if (node.background) primitives.push({ ...bounds, kind: "rect", color: node.background });
        const pad = node.padding ?? 0,
          gap = node.gap ?? 0;
        let cx = x + pad + (node.offset?.[0] ?? 0),
          cy = y + pad + (node.offset?.[1] ?? 0);
        for (const child of node.children) {
          visit(child, cx, cy, visible, animation, opacity);
          if (node.kind === "row") cx += child.width + gap;
          if (node.kind === "column") cy += child.height + gap;
        }
        break;
      }
      case "text":
        primitives.push({
          ...bounds,
          kind: "text",
          text: node.text,
          prefix: node.prefix ?? "",
          suffix: node.suffix ?? "",
          color: node.color ?? "#ffffff",
          shadow: node.shadow ?? true,
          align: node.align ?? "left",
        });
        break;
      case "rect":
        primitives.push({ ...bounds, kind: "rect", color: node.color });
        break;
      case "image":
        primitives.push({ ...bounds, kind: "image", texture: node.texture });
        break;
      case "progress":
        primitives.push({
          ...bounds,
          kind: "progress",
          value: node.value,
          max: node.max,
          color: node.color,
          background: node.background,
        });
        break;
    }
  }
  visit(root, 0, 0, []);
  return {
    id: definition.id,
    anchor: definition.anchor,
    offset: definition.offset ?? [0, 0],
    width: root.width,
    height: root.height,
    primitives,
    composed: !!definition.render,
    ...(definition.animation ? { animation: definition.animation } : {}),
  };
}
export function validateState(value: unknown, depth = 0): value is HudValue {
  if (depth > 12) return false;
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value))
    return value.length <= 1024 && value.every((item) => validateState(item, depth + 1));
  if (value && typeof value === "object")
    return (
      Object.keys(value).length <= 128 &&
      Object.values(value).every((item) => validateState(item, depth + 1))
    );
  return false;
}
export function mergeHudState(
  definition: HudDefinition,
  previous: HudState,
  patch: HudState,
): HudState {
  for (const [key, value] of Object.entries(patch)) {
    const original = definition.state[key];
    if (
      !Object.hasOwn(definition.state, key) ||
      !validateState(value) ||
      (original !== null &&
        value !== null &&
        (typeof value !== typeof original || Array.isArray(value) !== Array.isArray(original)))
    )
      throw Error("Invalid HUD state field: " + key);
  }
  return structuredCloneState({ ...previous, ...patch });
}
function structuredCloneState<T extends HudState>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}
export function applyHudPointer(def: HudDefinition, state: HudState, event: HudPointerEvent) {
  if (!def.onPointer) throw Error("HUD has no pointer handler: " + def.id);
  if (!event || (event.type !== "cancel" &&
      (!["down", "move", "up"].includes(event.type) || !Number.isFinite(event.x) || !Number.isFinite(event.y))))
    throw Error("Invalid HUD pointer event");
  const next = def.onPointer(Object.freeze(structuredCloneState(state)), event);
  return mergeHudState(def, state, next);
}
export function resolveHud(layout: HudLayout, state: HudState): HudFrame {
  const draw: HudDraw[] = [];
  for (const primitive of layout.primitives) {
    if (!primitive.visible.every((v) => valueOf<boolean>(v, state))) continue;
    const { x, y, width, height } = primitive,
      bounds = { x, y, width, height, ...(primitive.clip ? {clip:primitive.clip} : {}), ...(primitive.opacity === undefined ? {} : {opacity:primitive.opacity}), ...(primitive.animation ? { animation:primitive.animation } : {}) };
    switch (primitive.kind) {
      case "text":
        draw.push({
          ...bounds,
          kind: "text",
          text: primitive.prefix + String(valueOf(primitive.text, state)) + primitive.suffix,
          color: primitive.color,
          shadow: primitive.shadow,
          align: primitive.align,
        });
        break;
      case "rect":
        draw.push({ ...bounds, kind: "rect", color: primitive.color });
        break;
      case "image":
        draw.push({ ...bounds, kind: "image", texture: primitive.texture });
        break;
      case "progress":
        draw.push({ ...bounds, kind: "rect", color: primitive.background });
        const w = Math.round((width * progressLevel(primitive, state)) / progressSteps);
        if (w) draw.push({ ...bounds, width: w, kind: "rect", color: primitive.color });
        break;
    }
  }
  return {
    id: layout.id,
    anchor: layout.anchor,
    offset: layout.offset,
    width: layout.width,
    height: layout.height,
    draw,
    ...(layout.animation ? { animation: layout.animation } : {}),
  };
}
export function progressLevel(
  primitive: Extract<HudPrimitive, { kind: "progress" }>,
  state: HudState,
) {
  const max = valueOf<number>(primitive.max, state),
    value = valueOf<number>(primitive.value, state);
  return max > 0 ? Math.round(Math.max(0, Math.min(1, value / max)) * progressSteps) : 0;
}
// The Bedrock resource pack has a fixed geometry. Values and visibility travel independently.
export function hudGeometrySignature(layout: HudLayout): string {
  return JSON.stringify({
    anchor: layout.anchor,
    offset: layout.offset,
    width: layout.width,
    height: layout.height,
    animation: layout.animation,
    primitives: layout.primitives.map((p) => {
      const { visible, ...rest } = p;
      if (rest.opacity !== undefined) rest.opacity = 1;
      if (rest.clip) rest.clip = {...rest.clip, fraction:1};
      if (rest.kind === "text") {
        const { text, prefix, suffix, ...geometry } = rest;
        return geometry;
      }
      if (rest.kind === "progress") {
        const { value, max, ...geometry } = rest;
        return geometry;
      }
      return rest;
    }),
  });
}

export function assertHudGeometry(layout: HudLayout, expected: string): void {
  if (hudGeometrySignature(layout) !== expected)
    throw Error("HUD layout changed with state; use When, Visible or List to retain stable slots");
}
