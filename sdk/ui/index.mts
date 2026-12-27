import type { Player } from "../runtime.d.mts";
export { animate, type Transition, component, key, remember, onChange, rememberAnimation, animateAsState, tween, Clip, Opacity, type Tween, type Easing, type ClipEdge } from "./composition.mts";
import type { HudPointerEvent } from "./pointer.mts";
export { createLookPointer, tracePoints, type HudPoint, type HudPointerEvent } from "./pointer.mts";
export { defineScreen, DragPath, Pressable, Animated, type ScreenDefinition, type ScreenOptions, type ScreenState, type PatternDot, type DotState, type DragPathOptions } from "./screen.mts";
export { PatternGrid, Crosshair, drawPattern, type PatternState, type PatternOptions } from "./pattern.mts";
import type { UiAnimation } from "./animation.mts";
export { Animate, Fade, FadeIn, FadeOut, Slide, SlideIn, SlideOut, EaseIn, EaseOut, EaseInOut, Loop, animationFrame, type AnimationTrack, type UiAnimation, type UiAnimationFrame } from "./animation.mts";
export { defineContainerScreen, Slot, SlotGrid, type ContainerScreen, type ContainerSlot } from "./container.mts";

export type HudValue =
  string | number | boolean | null | readonly HudValue[] | { readonly [key: string]: HudValue };
export type HudState = Record<string, HudValue>;
export type Anchor =
  | "top_left"
  | "top_center"
  | "top_right"
  | "center_left"
  | "center"
  | "center_right"
  | "bottom_left"
  | "bottom_center"
  | "bottom_right";
type KeyOf<S, T> = string extends keyof S
  ? string
  : { [K in keyof S]: S[K] extends T ? K : never }[keyof S] & string;
export type Value<S, T> = T | { readonly field: KeyOf<S, T> };
export type Color = `#${string}`;
export interface HudStyle<S extends HudState> {
  readonly width: number;
  readonly height: number;
  readonly visible?: Value<S, boolean>;
  readonly opacity?: number;
  readonly clip?: import("./composition.mts").ClipRegion;
  readonly interaction?: import("./screen.mts").ScreenComponent;
}
export type HudNode<S extends HudState = HudState> = HudStyle<S> &
  (
    | {
        readonly kind: "row" | "column" | "stack";
        readonly children: readonly HudNode<S>[];
        readonly gap?: number;
        readonly padding?: number;
        readonly offset?: readonly [number, number];
        readonly background?: Color;
      }
    | {
        readonly kind: "text";
        readonly text: Value<S, string | number>;
        readonly prefix?: string;
        readonly suffix?: string;
        readonly color?: Color;
        readonly shadow?: boolean;
        readonly align?: "left" | "center" | "right";
      }
    | { readonly kind: "image"; readonly texture: `textures/${string}.png` }
    | { readonly kind: "rect"; readonly color: Color }
    | {
        readonly kind: "progress";
        readonly value: Value<S, number>;
        readonly max: Value<S, number>;
        readonly color: Color;
        readonly background: Color;
      }
  );
export interface HudDefinition<S extends HudState = HudState> {
  readonly wiki?: import("../wiki.mts").WikiNotes;
  readonly id: string;
  readonly state: S;
  readonly anchor: Anchor;
  readonly offset?: readonly [number, number];
  readonly animation?: UiAnimation;
  readonly screen?: import("./screen.mts").ScreenLayout;
  readonly root?: HudNode<S>;
  /** Pure local-coordinate input handler shared by the game and HUD preview. */
  readonly onPointer?: (state: Readonly<S>, event: HudPointerEvent) => S;
  readonly render?: (state: Readonly<S>) => HudNode;
}
export function defineHud<S extends HudState>(
  definition: HudDefinition<S> &
    ({ root: HudNode<S> } | { render: (state: Readonly<S>) => HudNode }),
): HudDefinition<S> {
  return definition;
}
type Widen<T> = T extends string
  ? string
  : T extends number
    ? number
    : T extends boolean
      ? boolean
      : T extends readonly (infer E)[]
        ? Widen<E>[]
        : T extends object
          ? { [K in keyof T]: Widen<T[K]> }
          : T;
export type HudPatch<S extends HudState> = { [K in keyof S]?: Widen<S[K]> };
export interface PlayerHud {
  readonly id: string;
  readonly anchor: Anchor;
  readonly offset?: readonly [number, number];
  readonly interval?: number;
  readonly preview?: Readonly<Record<string, number | string | boolean>>;
  readonly render: (player: Player) => HudNode;
}

/** The project compiler lifts gameplay reads into a player-specific state provider. */
export function definePlayerHud(definition: PlayerHud): PlayerHud {
  return definition;
}
export interface ChoiceSkin {
  readonly background: `textures/${string}.png`;
  readonly button: `textures/${string}.png`;
  readonly selected: `textures/${string}.png`;
  readonly hover: `textures/${string}.png`;
  readonly ink: Color;
  readonly label: Color;
}
export interface ChoiceForm {
  /** A 360 x 202 background with room for two rows and a page preview. */
  skin?: ChoiceSkin;
  title:string;
  rows:readonly {label:string;choices:readonly string[];selected:number}[];
  preview:(values:readonly number[])=>HudNode;
}
export interface HudAPI {
  /** Poll until the player confirms (indices) or cancels (null). Supported on Fabric, Forge, NeoForge and Bedrock. */
  openChoices(player:Pick<Player,"id">,form:ChoiceForm):()=>number[]|null|undefined;
  mount(hud: PlayerHud): () => void;
  open(player: { readonly id: string }, screen: import("./screen.mts").ScreenDefinition): void;
  show<S extends HudState>(
    player: { readonly id: string },
    definition: HudDefinition<S>,
    state?: HudPatch<NoInfer<S>>,
  ): void;
  update<S extends HudState>(
    player: { readonly id: string },
    definition: HudDefinition<S>,
    state: HudPatch<NoInfer<S>>,
  ): void;
  pointer<S extends HudState>(
    player: { readonly id: string },
    definition: HudDefinition<S>,
    event: HudPointerEvent,
  ): Readonly<S>;
  hide(player: { readonly id: string }): void;
}

/** Mark a UI function for preview while preserving its original function type. */
export function Preview<Render extends (state: never) => HudNode>(component: Render): Render;
export function Preview<S extends HudState>(
  _target: { readonly hud: HudDefinition<S> },
  _context: ClassDecoratorContext,
): void;
export function Preview(target: unknown, context?: ClassDecoratorContext): unknown {
  return context === undefined ? target : undefined;
}

export interface LayoutOptions {
  readonly width?: number;
  readonly height?: number;
  readonly gap?: number;
  readonly padding?: number;
  readonly background?: Color;
}
type Component = HudNode;
function container(
  kind: "row" | "column" | "stack",
  children: readonly Component[],
  options: LayoutOptions = {},
): Component {
  const padding = options.padding ?? 0,
    gap = options.gap ?? 0,
    totalGap = Math.max(0, children.length - 1) * gap;
  const width =
    kind === "row"
      ? children.reduce((sum, node) => sum + node.width, 0) + totalGap
      : Math.max(0, ...children.map((node) => node.width));
  const height =
    kind === "column"
      ? children.reduce((sum, node) => sum + node.height, 0) + totalGap
      : Math.max(0, ...children.map((node) => node.height));
  return {
    kind,
    children,
    padding,
    gap,
    background: options.background,
    width: options.width ?? width + padding * 2,
    height: options.height ?? height + padding * 2,
  };
}
export function Column(children: readonly Component[], options?: LayoutOptions): Component {
  return container("column", children, options);
}
export function Row(children: readonly Component[], options?: LayoutOptions): Component {
  return container("row", children, options);
}
export function Stack(children: readonly Component[], options?: LayoutOptions): Component {
  return container("stack", children, options);
}
/** Place a component relative to its parent's top left, preserving its measured extent. */
export function At(x: number, y: number, child: Component): Component {
  return { kind: "stack", offset: [x, y], children: [child], width: x + child.width, height: y + child.height };
}
export interface TextOptions {
  readonly width?: number;
  readonly height?: number;
  readonly color?: Color;
  readonly shadow?: boolean;
  readonly align?: "left" | "center" | "right";
}
export function Text(text: string | number, options: TextOptions = {}): Component {
  return {
    kind: "text",
    text,
    width: options.width ?? 120,
    height: options.height ?? 10,
    color: options.color,
    shadow: options.shadow,
    align: options.align,
  };
}
export interface ProgressOptions {
  readonly width?: number;
  readonly height?: number;
  readonly max?: number;
  readonly color?: Color;
  readonly background?: Color;
}
export function Progress(value: number, options: ProgressOptions = {}): Component {
  return {
    kind: "progress",
    value,
    max: options.max ?? 1,
    width: options.width ?? 100,
    height: options.height ?? 6,
    color: options.color ?? "#69c9db",
    background: options.background ?? "#28485c",
  };
}
export function Rect(color: Color, width: number, height: number): Component {
  return { kind: "rect", color, width, height };
}
export function Image(texture: `textures/${string}.png`, width: number, height: number): Component {
  return { kind: "image", texture, width, height };
}
/** Keeps a component's layout slot stable while changing its visibility. */
export function Visible(condition: boolean, child: Component): Component {
  return { ...child, visible: condition && child.visible !== false };
}

/** Both branches occupy the same layout slot, so changing the condition works on every backend. */
export function When(condition: boolean, content: Component, otherwise?: Component): Component {
  return Stack(
    otherwise
      ? [Visible(condition, content), Visible(!condition, otherwise)]
      : [Visible(condition, content)],
  );
}

/** A fixed-capacity list keeps native layout slots available when data arrives or disappears. */
export function List<T>(
  items: readonly T[],
  capacity: number,
  render: (item: T | undefined, index: number) => Component,
  options?: LayoutOptions,
): Component {
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 64)
    throw Error("Invalid HUD list capacity");
  if (items.length > capacity) throw Error("HUD list exceeds its declared capacity");
  return Column(
    Array.from({ length: capacity }, (_, index) =>
      Visible(index < items.length, render(items[index], index)),
    ),
    options,
  );
}
