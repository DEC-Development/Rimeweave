import type { HudDraw } from "../../../../sdk/ui/layout.mts";
import type { UiAnimation } from "../../../../sdk/ui/animation.mts";

export type JsonControl = Record<string, unknown>;

export function clipStyle(clip: HudDraw["clip"]) {
  return clip
    ? {
        clip_direction: { left: "left", right: "right", bottom: "down", top: "up" }[clip.from],
        clip_pixelperfect: false,
      }
    : {};
}

/** Keep the child control's alpha and collection bindings on the child itself. */
export function animatedControl(
  namespace: string,
  name: string,
  node: Pick<HudDraw, "x" | "y" | "animation" | "clip" | "opacity">,
  definitions: Record<string, JsonControl>,
  control: JsonControl,
): JsonControl {
  if (control.type !== "stack_panel") {
    if (node.opacity !== undefined) control.alpha = Number(control.alpha ?? 1) * node.opacity;
    if (node.clip)
      Object.assign(control, clipStyle(node.clip), { clip_ratio: 1 - node.clip.fraction });
  }
  if (!node.animation) return control;
  if (control.type === "stack_panel")
    return {
      ...control,
      ...bedrockUiAnimation(namespace, name, node.animation, [node.x, node.y], definitions),
    };
  const { anchor_from, anchor_to, offset, size, layer, ...child } = control;
  return {
    type: "panel",
    anchor_from,
    anchor_to,
    offset,
    size,
    layer,
    ...bedrockUiAnimation(namespace, name, node.animation, [node.x, node.y], definitions),
    controls: [{ content: { ...child, size } }],
  };
}

/** Generate native JSON UI animation references and their definitions. */
export function bedrockUiAnimation(
  namespace: string,
  name: string,
  animation: UiAnimation | undefined,
  offset: readonly [number, number],
  definitions: Record<string, JsonControl>,
): JsonControl {
  if (!animation) return {};
  const easing = {
    linear: "linear",
    easeIn: "in_quad",
    easeOut: "out_quad",
    easeInOut: "in_out_quad",
  }[animation.easing ?? "linear"];
  const properties: JsonControl = {};
  function track(suffix: string, type: string, from: unknown, to: unknown) {
    const key = name + "_" + suffix;
    const ref = `@${namespace}.${key}`;
    definitions[key] = {
      anim_type: type,
      easing,
      duration: animation!.duration / 20,
      from,
      to,
      ...(animation!.repeat === "loop" ? { next: ref } : {}),
    };
    return ref;
  }
  if (animation.opacity) {
    properties.alpha = track("alpha", "alpha", ...animation.opacity);
    properties.propagate_alpha = true;
  }
  if (animation.offset) {
    const [from, to] = animation.offset.map((point) => [
      offset[0] + point[0],
      offset[1] + point[1],
    ]);
    properties.offset = track("offset", "offset", from, to);
  }
  return properties;
}
