import { render } from "@dec-development/rimeweave/render";
import { vec, type Player, type Vector3 } from "@dec-development/rimeweave/runtime";
import { options, type Gate } from "./gate-tools.mts";

type Bars = [number, number, number, number, number][];
const cyan = 0x39eee1,
  gold = 0xffb540,
  red = 0xff475d;
const shown = new Map<string, { token: string; age: number }>();
export function forget(p: Player) {
  if (shown.delete(p.id)) {
    for (const id of ["guide", "arrow", "anchor"]) render.clearSurface(p, id);
    p.actionBar("");
  }
}
export function disconnected(id: string) {
  shown.delete(id);
}
function changed(p: Player, token: string, title: string) {
  const last = shown.get(p.id);
  if (last?.token === token) {
    // Vanilla fades the action bar even while the geometry stays on screen.
    if (++last.age >= 30) {
      p.actionBar(title);
      last.age = 0;
    }
    return false;
  }
  shown.set(p.id, { token, age: 0 });
  p.actionBar(title);
  return true;
}
export function mark(p: Player, block: Vector3, invalid: boolean) {
  const center = vec.add(block, vec.of(0.5, 0.5, 0.5)),
    normal = vec.normalize(vec.subtract(p.eyePosition, center));
  if (!changed(p, JSON.stringify([block, normal, invalid]), invalid ? "§c×" : "§b⌜  ⌟")) return;
  const bars: Bars = [];
  for (const a of [-1, 1])
    for (const b of [-1, 1])
      bars.push(
        [a * 0.14, b * 0.2, 0.16, 0.04, invalid ? red : cyan],
        [a * 0.2, b * 0.14, 0.04, 0.16, invalid ? red : cyan],
      );
  render.drawRects(
    p,
    "guide",
    { center: vec.add(center, vec.scale(normal, 0.88)), normal, width: 1, height: 1 },
    bars,
  );
  render.clearSurface(p, "arrow");
  render.clearSurface(p, "anchor");
}
export function guide(p: Player, g: Gate, second: boolean, scale: number, valid: boolean) {
  const color = !valid ? red : second ? gold : cyan;
  const title = `${valid ? (second ? "§6" : "§b") : "§c× "}${g.width} × ${g.height}${second ? "   §b■ §f→ §6■  " + +scale.toFixed(2) + "×" : ""}`;
  if (!changed(p, JSON.stringify([g, second, scale, valid]), title)) return;
  const w = g.width / 2,
    h = g.height / 2,
    bars: Bars = [];
  for (const a of [-1, 1]) {
    for (const b of [-1, 1])
      bars.push(
        [a * (w - 0.15), b * (h - 0.03), 0.3, 0.06, color],
        [a * (w - 0.03), b * (h - 0.15), 0.06, 0.3, color],
      );
    for (let x = 0.5 - w; x < w; x++)
      bars.push([x, a * (h - 0.02), g.hidden ? 0.055 : 0.32, 0.034, color]);
    for (let y = 0.5 - h; y < h; y++)
      bars.push([a * (w - 0.02), y, 0.034, g.hidden ? 0.055 : 0.32, color]);
  }
  if (!valid) {
    for (let i = -4; i <= 4; i++)
      for (const sign of [-1, 1]) bars.push([i * 0.05, sign * i * 0.05, 0.052, 0.052, red]);
  } else if (second) {
    // Compare silhouettes on a common baseline, independent of the player's current scale.
    const unit = Math.min(0.72, g.height * 0.65) / Math.max(1, scale);
    for (const [x, k, c] of [
      [-0.19, unit, cyan],
      [0.19, unit * scale, gold],
    ]) {
      bars.push(
        [x, -0.29 + 0.86 * k, 0.25 * k, 0.25 * k, c],
        [x, -0.29 + 0.5 * k, 0.33 * k, 0.42 * k, c],
      );
      for (const sign of [-1, 1])
        bars.push([x + sign * 0.095 * k, -0.29 + 0.15 * k, 0.125 * k, 0.3 * k, c]);
    }
  }
  render.drawRects(p, "guide", g, bars);
  const { right, up, front } = render.surfaceAxes(g);
  const center = vec.add(vec.add(g.center, vec.scale(right, -w + 0.16)), vec.scale(front, 0.4));
  const arrow: Bars = [[0, -0.07, 0.045, 0.64, color]];
  for (let i = 0; i < 5; i++) arrow.push([0, 0.35 - i * 0.045, 0.045 * (1 + i), 0.046, color]);
  const accent = [0xeefaff, 0x76ff9b, 0xff8ba0, 0xc893ff][options(p).plane] ?? cyan;
  arrow.push([0, -0.36, 0.18, 0.06, valid ? accent : red]);
  // Two fins make the normal visible both from above and from the side.
  render.drawRects(p, "arrow", { ...g, center, normal: up, up: front }, arrow);
  render.drawRects(p, "anchor", { ...g, center, normal: right, up: front }, arrow);
}
