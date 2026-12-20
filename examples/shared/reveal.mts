import { animate, component, type HudNode } from "@dec-development/rimeweave/ui";

type RevealOptions = { duration?: number; fromY?: number };

export const Reveal = component((child: HudNode, { duration = 6, fromY = 0 }: RevealOptions = {}) =>
  animate(child, {
    duration,
    easing: "easeOut",
    opacity: [0, 1],
    offset: fromY ? [[0, fromY], [0, 0]] : undefined,
  }),
);
