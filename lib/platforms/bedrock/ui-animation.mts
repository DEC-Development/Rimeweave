import type { UiAnimation } from "../../../sdk/ui/animation.mts";

export type JsonControl = Record<string, unknown>;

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
