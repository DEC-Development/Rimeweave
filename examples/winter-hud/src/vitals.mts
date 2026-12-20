import {
  animate,
  At,
  Clip,
  component,
  Image,
  onChange,
  Opacity,
  rememberAnimation,
  Stack,
  Text,
  tween,
} from "@dec-development/rimeweave/ui";

const LifeLabel = component((points: number, critical: boolean) => {
  if (critical) return Text(points, { width: 79, height: 9, align: "center", color: "#ffba89" });
  return Text(points, { width: 79, height: 9, align: "center" });
});

export function HealthBar(health: number, maximum: number) {
  const fraction = health / Math.max(1, maximum);
  const motion = { duration: 6, easing: "outCirc" } as const;
  const fill = animate(fraction, motion);
  const trail = animate(fraction, {
    ...motion,
    delay: (from, to) => (from - to > 0.5 ? 20 : 0),
  });
  const flash = rememberAnimation(0);
  onChange(fraction, (next, previous) => {
    if (next < previous) flash.snapTo(1).thenTo(0, tween(6));
  });

  return Stack([
    Image("textures/winter/track.png", 79, 9),
    Clip(trail, Image("textures/winter/trail.png", 79, 9)),
    Clip(fill, Image("textures/winter/health.png", 79, 9)),
    Opacity(flash.value, Clip(fraction, Image("textures/winter/impact.png", 79, 9))),
    LifeLabel(Math.ceil(health), fraction <= 0.25),
  ]);
}

export function Crystal(mana: number, experience: number) {
  const power = animate(mana / 100, { duration: 4 });
  const level = animate(experience, { duration: 4 });
  return Stack([
    Clip(level, Image("textures/winter/ring.png", 41, 41), "bottom"),
    At(7, 7, Clip(power, Image("textures/winter/crystal.png", 28, 28), "bottom")),
    Text(Math.floor(mana), { width: 41, height: 41, align: "center", color: "#d4fffa" }),
  ]);
}

export const Skill = component((icon: "sword" | "armor", ready: number) => {
  const fill = animate(ready, { duration: 4 });
  return Clip(fill, Image(`textures/winter/${icon}.png`, 20, 20), "bottom");
});
