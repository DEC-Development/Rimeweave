import type { UiAnimation } from "../../../sdk/ui/animation.mts";

export function validateAnimation(animation: UiAnimation | undefined) {
  if (!animation) return;
  if (!Number.isInteger(animation.duration) || animation.duration < 1 || animation.duration > 1200)
    throw Error("UI animation duration must be between 1 and 1200 ticks");
  if (animation.easing && !["linear", "easeIn", "easeOut", "easeInOut"].includes(animation.easing))
    throw Error("Invalid UI animation easing");
  if (animation.repeat && !["once", "loop"].includes(animation.repeat))
    throw Error("Invalid UI animation repeat mode");
  if (!animation.opacity && !animation.offset)
    throw Error("UI animation needs an opacity or offset track");
  if (
    animation.opacity &&
    (animation.opacity.length !== 2 ||
      animation.opacity.some((v) => !Number.isFinite(v) || v < 0 || v > 1))
  )
    throw Error("Invalid UI opacity animation");
  if (
    animation.offset &&
    (animation.offset.length !== 2 ||
      animation.offset.some(
        (point) =>
          point.length !== 2 || point.some((v) => !Number.isFinite(v) || Math.abs(v) > 2048),
      ))
  )
    throw Error("Invalid UI offset animation");
}
