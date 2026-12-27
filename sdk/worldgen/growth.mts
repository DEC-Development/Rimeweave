import type { BlockId, Grove, Template } from "../worldgen.mts";
import type { Column, Placement } from "./terrain.mts";
import { hash, rotate } from "./terrain.mts";

// The crown can extend beyond its root's chunk. Each chunk samples the same world-space
// cells and keeps only its own voxels. No ordering or loaded-neighbour requirement.
export function growth(groves: readonly Grove[], key: number,
  noise: (x: number, z: number, period: number, salt: number) => number) {
  const species = groves.flatMap((g, i) => g.form ? [{ g, i, variants: g.variants.map(profile) }] : []);
  if (!species.length) return;
  function profile(v: Template) {
    const blocks = v.boxes.map(b => b.block).filter(b => typeof b === "string");
    return {
      height: 1 + Math.max(...v.boxes.map(b => b.to[1])),
      turns: [0, 1, 2, 3].map(n => v.boxes.map(b => rotate(b, n))),
      stem: blocks.find(b => b.endsWith("_log") || b.endsWith("_stem")),
      leaves: [...new Set(blocks.filter(b => b.endsWith("_leaves") || b.endsWith("_wart_block")))],
    };
  }
  return function grow(ox: number, oz: number, sea: number, portal: boolean,
    sample: (x: number, z: number) => Column, sites: (x: number, z: number) => Placement[],
    margin: (p: Placement, x: number, z: number) => number) {
    const cells = new Map<number, BlockId>();
    // Different spacing for the understory and the canopy. Jitter is independent of chunk alignment.
    for (const step of [4, 7]) {
      const low = step === 4, reach = low ? 7 : 14;
      for (let i = Math.floor((ox - reach) / step); i <= Math.floor((ox + 15 + reach) / step); i++)
        for (let j = Math.floor((oz - reach) / step); j <= Math.floor((oz + 15 + reach) / step); j++) {
          const rand = (salt: number) => hash(key, i, j, 7000 + step * 100 + salt);
          const x = i * step + rand(0) % step, z = j * step + rand(1) % step;
          const distance = Math.max(ox - x, x - ox - 15, oz - z, z - oz - 15);
          if (distance > reach) continue;
          const base = sample(x, z);
          if (base.entrance || base.height <= sea) continue;
          let total = 0, choice: typeof species[number] | undefined;
          for (const s of species) {
            const g = s.g;
            if ((g.form === "ground") !== low || (g.biomes.length && !g.biomes.includes(base.biome))) continue;
            // A few individuals spill into neighbouring habitats. Exposed crests stay above the tree line.
            if (g.form === "tree" && base.habitat === "ridge" && g.habitat !== "ridge") continue;
            const affinity = !g.habitat ? 1 : g.habitat === base.habitat ? 1.65 : 0.055;
            const patch = Math.max(0, 0.55 + noise(x, z, low ? 18 : 41, 300 + s.i));
            const weight = Math.sqrt(g.attempts) * g.chance * patch * affinity;
            total += weight;
            if (rand(100 + s.i) / 4294967296 * total < weight) choice = s;
          }
          const cover = (low ? 0.72 : 0.62) + 0.76 * noise(x, z, low ? 12 : 28, low ? 381 : 382) +
            0.49 * noise(x, z, low ? 29 : 69, low ? 383 : 384);
          if (!choice || rand(2) / 4294967296 >= cover * Math.min(1.15, total * (low ? 0.72 : 0.43))) continue;
          const v = choice.variants[rand(3) % choice.variants.length], tree = choice.g.form === "tree";
          // Group outcrops on exposed patches. Leave the ground between them open.
          if (!low && !tree && rand(15) / 4294967296 > 0.1 + noise(x, z, 73, 385)) continue;
          const radius = reach;
          if ((portal && Math.max(Math.abs(x - 8), Math.abs(z - 8)) <= radius + 5) ||
              sites(x, z).some(p => margin(p, x, z) <= radius)) continue;
          const slope = choice.g.maxSlope;
          if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => {
            const c = sample(x + dx, z + dz);
            return c.entrance || Math.abs(c.height - base.height) > slope;
          })) continue;
          const size = low ? (v.height < 4 ? 100 : 70 + rand(4) % 45) : (tree ? 72 : 36) + rand(4) % (tree ? 62 : 45);
          const stature = !tree ? 1 : base.habitat === "shelter" ? 1.1 : base.habitat === "slope" ? 0.72 : 1;
          const scale = Math.round(size * stature), height = Math.max(1, Math.floor(v.height * scale / 100));
          if (base.height + height + 3 > 319) continue;
          const lean = low ? 0 : Math.min(4, Math.floor(height / 5));
          const windX = rand(5) % (2 * lean + 1) - lean, windZ = rand(6) % (2 * lean + 1) - lean;
          const spanX = low ? 80 + rand(7) % 21 : 82 + rand(7) % 59, spanZ = low ? 80 + rand(8) % 21 : 82 + rand(8) % 59;
          const axis = (q: number, span: number) => Math.floor((q * span + 50) / 100);
          function paint(dx: number, dy: number, dz: number, id: BlockId) {
            const wx = x + dx, wz = z + dz;
            if (wx < ox || wx > ox + 15 || wz < oz || wz > oz + 15) return;
            const c = sample(wx, wz);
            if (c.entrance || (low && c.height <= sea) || (portal && Math.max(Math.abs(wx - 8), Math.abs(wz - 8)) <= 5)) return;
            const y = (low ? c.height : base.height) + dy + 1;
            if (y <= Math.max(c.height, sea) || y > 319) return;
            if (sites(wx, wz).some(p => margin(p, wx, wz) <= 0)) return;
            const index = (wz - oz) * 16 + wx - ox;
            if (!dy && !low && c.height > sea && base.height - c.height <= slope)
              for (let h = c.height + 1; h < y; h++) cells.set(h * 256 + index, id);
            cells.set(y * 256 + index, id);
          }
          // Stretch connected runs together. A bent trunk bridges each sideways step.
          for (const b of v.turns[rand(9) % 4]) {
            if (typeof b.block !== "string") throw Error("Unresolved grove block: " + b.block.id);
            const id = b.block;
            const lo = Math.floor(b.from[1] * scale / 100), hi = Math.max(lo, Math.floor((b.to[1] + 1) * scale / 100) - 1);
            const left = axis(b.from[0], spanX), right = Math.max(left, axis(b.to[0] + 1, spanX) - 1);
            const front = axis(b.from[2], spanZ), back = Math.max(front, axis(b.to[2] + 1, spanZ) - 1);
            for (let y = lo; y <= hi; y++) {
              const dx = Math.trunc(y * windX / height), dz = Math.trunc(y * windZ / height);
              for (let a = left; a <= right; a++) for (let b = front; b <= back; b++) paint(a + dx, y, b + dz, id);
              if (id === v.stem && y > lo) {
                const px = Math.trunc((y - 1) * windX / height), pz = Math.trunc((y - 1) * windZ / height);
                if (px !== dx || pz !== dz) {
                  paint(left + px, y, front + pz, id);
                  paint(left + dx, y, front + pz, id);
                }
              }
            }
          }
          if (low) continue;
          // Each live tree sprouts its own lateral branches. Stone has shorter satellite spurs.
          const count = 1 + rand(10) % (tree ? 4 : 3);
          for (let k = 0; k < count; k++) {
            const n = rand(11 + k), side = (rand(16) + k) & 3, dx = [1, 0, -1, 0][side], dz = [0, 1, 0, -1][side];
            if (tree && v.stem && v.leaves.length) {
              const y = Math.floor(height * (34 + (n >>> 3) % 35) / 100);
              const a = Math.trunc(y * windX / height), b = Math.trunc(y * windZ / height);
              const length = 2 + (n >>> 8) % (height > 18 ? 4 : 2);
              for (let j = 0; j <= length; j++) {
                paint(a + dx * j, y + (j >> 1), b + dz * j, v.stem);
                if (j & 1) paint(a + dx * j, y + (j >> 1) + 1, b + dz * j, v.stem);
              }
              const leaf = v.leaves[(n >>> 15) % v.leaves.length];
              const r = height > 14 ? 2 : 1;
              for (let h = 0; h <= 1; h++) for (let u = -r; u <= r; u++) for (let w = -r; w <= r; w++)
                if (u * u + w * w + h * r <= r * r + 1 && (u || w || h))
                  paint(a + dx * length + u, y + (length >> 1) + h, b + dz * length + w, leaf);
            } else if (!tree) {
              const boxes = v.turns[0], id = boxes[(n >>> 9) % Math.min(4, boxes.length)].block as BlockId;
              const h = Math.floor(height * (18 + (n >>> 5) % 45) / 100);
              for (let y = 0; y <= h; y++) for (let a = 0; a <= (y < h / 2 ? 2 : 1); a++) {
                const r = 1 + a + Math.trunc(y * 2 / Math.max(1, h));
                paint(dx * r, y, dz * r, id);
                if (y < h - 1) paint(dx * r + dz, y, dz * r - dx, id);
              }
            }
          }
        }
    }
    return cells;
  };
}
