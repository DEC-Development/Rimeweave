import { rgbaPng } from "./png.mts";
import type { HudDefinition } from "../../../sdk/ui/index.mts";
import { screenFace, strokeSprite, type ScreenLayout } from "../../../sdk/ui/screen.mts";
import { validateAnimation } from "./animation.mts";
import { patternMiddle, patternPoints } from "../../../sdk/ui/pattern.mts";

export function screenPlan({ grid, ...options }: ScreenLayout) {
  const points = grid
    ? patternPoints(grid).map((p) => ({ ...p, x: p.x + grid.x, y: p.y + grid.y }))
    : [];
  const dots =
    grid?.dots.map(({ idle, selected }) => {
      const face = (node: typeof idle) => ({
        width: node.width,
        height: node.height,
        ...screenFace(node),
      });
      return { idle: face(idle), selected: face(selected) };
    }) ?? [];
  const edges = points.flatMap((a) =>
    points
      .filter((b) => a.id < b.id)
      .map((b) => {
        const { texture, width, height } = strokeSprite(
          Math.abs(b.x - a.x),
          a.x > b.x ? a.y - b.y : b.y - a.y,
          grid!.line,
        );
        return {
          a: a.id,
          b: b.id,
          via: patternMiddle(a.id, b.id) ?? 0,
          x: (a.x + b.x) / 2,
          y: (a.y + b.y) / 2,
          width,
          height,
          texture,
        };
      }),
  );
  return {
    ...options,
    widgets: [...options.widgets].sort(
      (a, b) =>
        Number(!!a.pressed || !!a.idle.animation) - Number(!!b.pressed || !!b.idle.animation),
    ),
    points,
    edges,
    dots,
    line: grid?.line,
    sequence: grid?.sequence ?? [],
    radius: grid?.radius ?? 0,
    grid: grid ? { x: grid.x, y: grid.y, size: 3 * grid.spacing + 1 } : undefined,
  };
}
export type ScreenPlan = ReturnType<typeof screenPlan>;

export function compileScreens(huds: HudDefinition[]) {
  return huds.flatMap((hud) => {
    if (!hud.screen) return [];
    const plan = screenPlan(hud.screen);
    for (const face of [
      ...plan.widgets.flatMap(w => [w.idle, w.pressed]),
      ...plan.dots.flatMap(d => [d.idle, d.selected]),
    ]) {
      validateAnimation(face?.animation);
      for (const part of face?.draw ?? []) validateAnimation(part.animation);
    }
    return [plan];
  });
}

// Rasterize a round-ended line once for each distinct orientation and size.
// Both native packs and the preview serve exactly these pixels.
export function screenTextures(plans: ScreenPlan[]) {
  const textures = new Map<string, Uint8Array>();
  for (const { line, edges, points } of plans) {
    if (!line) continue;
    const rgba = Buffer.from(line.color.slice(1) + (line.color.length === 7 ? "ff" : ""), "hex");
    for (const { texture, width, height, a, b } of edges) {
      const path = texture + ".png";
      if (textures.has(path)) continue;
      const from = points[a - 1],
        to = points[b - 1];
      const dx = to.x - from.x,
        dy = to.y - from.y;
      const length = dx * dx + dy * dy;
      const pixels = new Uint8Array(width * height * 4);
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
          const u = x - (width - 1) / 2,
            v = y - (height - 1) / 2;
          const t = Math.max(-0.5, Math.min(0.5, (u * dx + v * dy) / length));
          const coverage = Math.min(1, (line.width + 1) / 2 - Math.hypot(u - t * dx, v - t * dy));
          if (coverage <= 0) continue;
          const offset = (y * width + x) * 4;
          pixels.set(rgba, offset);
          pixels[offset + 3] = Math.round(rgba[3] * coverage);
        }
      textures.set(path, rgbaPng(width, height, pixels));
    }
  }
  return textures;
}
