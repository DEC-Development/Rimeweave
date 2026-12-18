import type { HudDefinition, HudNode, HudState, HudValue, Value, Anchor, Color } from "./index.mts";
export const progressSteps = 20;
export const textWidth = 48;
type Rect = { x: number; y: number; width: number; height: number };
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
  anchor: Anchor;
  offset: readonly [number, number];
  width: number;
  height: number;
  draw: HudDraw[];
}
export function valueOf<T>(value: T | { readonly field: string }, state: HudState): T {
  return typeof value === "object" && value !== null && "field" in value
    ? (state[value.field] as T)
    : (value as T);
}
export function materializeHud(
  definition: HudDefinition,
  state: HudState = definition.state,
): HudNode {
  const root = definition.render
    ? definition.render(Object.freeze(structuredCloneState(state)))
    : definition.root;
  if (!root) throw Error("HUD needs root or render");
  return root;
}
export function layoutHud(
  definition: HudDefinition,
  state: HudState = definition.state,
): HudLayout {
  const root = materializeHud(definition, state);
  const primitives: HudPrimitive[] = [];
  function visit(node: HudNode, x: number, y: number, inherited: Visibility) {
    const visible = node.visible === undefined ? inherited : [...inherited, node.visible];
    const bounds = { x, y, width: node.width, height: node.height, visible };
    switch (node.kind) {
      case "row":
      case "column":
      case "stack": {
        if (node.background) primitives.push({ ...bounds, kind: "rect", color: node.background });
        const pad = node.padding ?? 0,
          gap = node.gap ?? 0;
        let cx = x + pad,
          cy = y + pad;
        for (const child of node.children) {
          visit(child, cx, cy, visible);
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
export function resolveHud(layout: HudLayout, state: HudState): HudFrame {
  const draw: HudDraw[] = [];
  for (const primitive of layout.primitives) {
    if (!primitive.visible.every((v) => valueOf<boolean>(v, state))) continue;
    const { x, y, width, height } = primitive,
      bounds = { x, y, width, height };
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
    anchor: layout.anchor,
    offset: layout.offset,
    width: layout.width,
    height: layout.height,
    draw,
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
/** Fixed-width slots avoid arithmetic and string parsing differences in JSON UI. */
export function utf8Length(text: string): number {
  let bytes = 0;
  for (const char of text) {
    const code = char.codePointAt(0)!;
    bytes += code < 128 ? 1 : code < 2048 ? 2 : code < 65536 ? 3 : 4;
  }
  return bytes;
}
export function encodeHud(namespace: string, layout: HudLayout, state: HudState) {
  let data = "rw:" + namespace + ":" + layout.id + "|";
  for (const p of layout.primitives) {
    data += p.visible.every((v) => valueOf<boolean>(v, state)) ? "Y" : "N";
    if (p.kind === "text" && (layout.composed || typeof p.text === "object")) {
      const value = p.prefix + String(valueOf(p.text, state)) + p.suffix;
      let length = 0;
      for (const char of value) {
        const code = char.codePointAt(0)!;
        if (code < 32 || code === 127 || code === 167 || code > 0xffff)
          throw Error(
            "Bedrock dynamic HUD text must use printable BMP characters without formatting codes",
          );
        length += code < 128 ? 1 : code < 2048 ? 2 : 3;
      }
      if (length > textWidth)
        throw Error("Bedrock dynamic HUD text exceeds " + textWidth + " UTF-8 bytes");
      data += "_" + String(length).padStart(2, "x") + value + " ".repeat(textWidth - length);
    }
    if (p.kind === "progress") data += String.fromCharCode(65 + progressLevel(p, state));
  }
  return data;
}

// The Bedrock resource pack has a fixed geometry. Values and visibility travel independently.
export function hudGeometrySignature(layout: HudLayout): string {
  return JSON.stringify({
    anchor: layout.anchor,
    offset: layout.offset,
    width: layout.width,
    height: layout.height,
    primitives: layout.primitives.map((p) => {
      const { visible, ...rest } = p;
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
