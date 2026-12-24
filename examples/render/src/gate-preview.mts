import { render, type Surface } from "@dec-development/rimeweave/render";
import { vec, type Player, type Vector3 } from "@dec-development/rimeweave/runtime";
import { options, ratios, type Gate } from "./gate-tools.mts";

type Bars = [number, number, number, number, number][];
const cyan = 0x39eee1,
  gold = 0xffb540,
  red = 0xff475d;
// Five-bit rows, read from top to bottom. Each run becomes one rectangle.
const buttons = [
  ["减宽", 0, 17, 31, 17, 0, 14],
  ["加宽", 0, 17, 31, 17, 4, 14, 4],
  ["减高", 14, 4, 4, 14, 0, 14],
  ["加高", 14, 4, 4, 14, 4, 14, 4],
  ["重置尺寸", 31, 21, 31, 21, 31],
  ["竖直", 14, 10, 10, 10, 10, 31],
  ["地板", 4, 14, 21, 4, 0, 31],
  ["天花板", 31, 0, 4, 21, 14, 4],
  ["沿视线", 1, 2, 4, 8, 16, 31],
  ["嵌入", 27, 17, 0, 17, 27],
  ["边框", 31, 17, 17, 17, 31],
  ["倍率", 7, 1, 5, 8, 23, 16, 28],
  ["恢复体型", 4, 0, 14, 4, 10],
  ["漩涡", 15, 16, 23, 21, 17, 14],
  ["完成", 0, 1, 2, 20, 8],
] as const;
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
function panel(p: Player, dir: Vector3): Surface {
  return {
    center: vec.add(p.eyePosition, vec.scale(dir, 0.8)),
    normal: vec.scale(dir, -1),
    width: 1.2,
    height: 0.72,
  };
}
export function hovered(p: Player, dir: Vector3) {
  const hit = render.intersectSurface(
    panel(p, dir),
    p.eyePosition,
    vec.add(p.eyePosition, vec.scale(p.viewDirection, 2)),
  );
  if (!hit) return -1;
  const col = Math.round(hit.horizontal / 0.24),
    row = Math.round(-hit.vertical / 0.24);
  return Math.abs(col) <= 2 && Math.abs(row) <= 1 ? 7 + row * 5 + col : -1;
}
export function showPanel(p: Player, dir: Vector3, warped: boolean) {
  const s = options(p),
    i = hovered(p, dir),
    face = panel(p, dir);
  const title = `${s.width} × ${s.height}   ${buttons[i]?.[0] ?? ""}   ${s.ratio ? ratios[s.ratio] + "×" : "自动"}`;
  if (!changed(p, JSON.stringify([face, i, s, warped]), title)) return;
  const back: Bars = [],
    icons: Bars = [];
  buttons.forEach(([_, ...rows], n) => {
    const x = ((n % 5) - 2) * 0.24,
      y = (1 - Math.floor(n / 5)) * 0.24;
    const active = n === 5 + s.plane || (n === 10 && !s.invisible) || (n === 13 && warped);
    back.push([x, y, 0.229, 0.229, i === n ? 0x986124 : active ? 0x126862 : 0x201f38]);
    const color = i === n ? 0xffedac : active || n === 14 ? cyan : 0xd5defa;
    rows.forEach((bits, r) => {
      for (let j = 0; j < 5;) {
        if (!(bits & (16 >> j))) {
          j++;
          continue;
        }
        const start = j++;
        while (j < 5 && bits & (16 >> j)) j++;
        icons.push([
          x + ((start + j) / 2 - 2.5) * 0.022,
          y + ((rows.length - 1) / 2 - r) * 0.022,
          (j - start) * 0.022,
          0.022,
          color,
        ]);
      }
    });
  });
  render.drawRects(p, "guide", face, back);
  render.drawRects(
    p,
    "arrow",
    { ...face, center: vec.add(face.center, vec.scale(face.normal, 0.003)) },
    icons,
  );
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
