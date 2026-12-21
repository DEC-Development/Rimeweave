import type { BlockId, WorldDefinition, Point, Template, Box } from "../worldgen.mts";
export interface Column {
  height: number;
  biome: string;
  surface: BlockId;
  soil: BlockId;
  ice?: BlockId;
}
export interface Placement {
  x: number;
  y: number;
  z: number;
  template: Template;
  residents?: import("../worldgen.mts").Landmark["residents"];
  turns: number;
  radius: number;
  blend: number;
}
export type Write =
  | { kind: "fill"; block: BlockId; from: Point; to: Point }
  | { kind: "points"; block: BlockId; points: Point[] }
  | { kind: "structure"; name: string; at: Point };

export function seedKey(seed: string) {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (Math.imul(h, 31) + seed.charCodeAt(i)) | 0;
  return h;
}
export function hash(key: number, x: number, z: number, k: number) {
  let a = key ^ Math.imul(x, 0x1f1f1f1f) ^ Math.imul(z, 0x6c8e9cf5) ^ Math.imul(k, 0x9e3779b9);
  a = Math.imul(a ^ (a >>> 16), 0x7feb352d);
  a = Math.imul(a ^ (a >>> 15), 0x846ca68b);
  return (a ^ (a >>> 16)) >>> 0;
}
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const fade = (v: number) => v * v * v * (v * (v * 6 - 15) + 10);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export function footprint(t: Template) {
  return Math.max(
    ...t.boxes.flatMap((b) => [b.from, b.to].flatMap((p) => [Math.abs(p[0]), Math.abs(p[2])])),
  );
}
export function rotate(b: Box, turns: number): Box {
  function point([x, y, z]: Point) {
    for (let i = 0; i < turns; i++) [x, z] = [-z, x];
    return [x, y, z];
  }
  const a = point(b.from),
    c = point(b.to);
  return {
    block: b.block,
    from: [Math.min(a[0], c[0]), a[1], Math.min(a[2], c[2])],
    to: [Math.max(a[0], c[0]), c[1], Math.max(a[2], c[2])],
  };
}
export function piece(name: string, turns: number, dx: number, dz: number) {
  return name + "_r" + turns + "_" + (dx + 32) + "_" + (dz + 32);
}
/** Stateless world-coordinate sampling. Region planning never consults neighbouring chunks. */
export function createGenerator(world: WorldDefinition, seed: string) {
  const t = world.terrain,
    key = seedKey((t.seed ?? seed) + ":" + world.id);
  function noise(x: number, z: number, period: number, salt: number) {
    x /= period * t.scale;
    z /= period * t.scale;
    const i = Math.floor(x),
      j = Math.floor(z),
      u = x - i,
      v = z - j;
    function dot(a: number, b: number) {
      const bits = hash(key, i + a, j + b, salt) & 7;
      const dx = (bits & 1 ? 1 : -1) * (u - a),
        dz = (bits & 2 ? 1 : -1) * (v - b);
      return bits & 4 ? dx + dz : bits & 2 ? (bits & 1 ? v - b : b - v) : dx;
    }
    return (
      mix(mix(dot(0, 0), dot(1, 0), fade(u)), mix(dot(0, 1), dot(1, 1), fade(u)), fade(v)) * 1.55
    );
  }
  function raw(x: number, z: number) {
    if (t.warp) {
      const u = x;
      x += noise(x, z, 86, 14) * t.warp;
      z += noise(u, z, 86, 15) * t.warp;
    }
    const land = noise(x, z, 205, 1),
      erosion = noise(x, z, 125, 2);
    const ridge = 1 - Math.abs(noise(x, z, 102, 3));
    const river = 1 - fade(clamp(Math.abs(noise(x, z, 160, 4)) / 0.075));
    const h =
      t.sea +
      8 +
      t.relief *
        (land * 26 +
          ridge ** 3 * clamp(0.46 - erosion) * 32 +
          noise(x, z, 36, 5) * 5 +
          noise(x, z, 12, 6) * 1.7);
    return Math.max(6, Math.min(180, mix(h, Math.min(t.sea - 3, h), river)));
  }
  function biome(x: number, z: number, y: number) {
    const elevation = (y - t.sea - 8) / 32;
    const temp = noise(x, z, 147, 11) - elevation * 0.48,
      wet = noise(x, z, 123, 12);
    let best = world.biomes[0],
      score = Infinity;
    for (const b of world.biomes) {
      const d =
        (b.temperature - temp) ** 2 + (b.moisture - wet) ** 2 + (b.elevation - elevation) ** 2;
      if (d < score) {
        best = b;
        score = d;
      }
    }
    return best;
  }
  const layers = world.structures.map((s, i) => ({
    s,
    i,
    r: Math.max(...s.variants.map(footprint)),
  }));
  const cache = new Map<string, Placement | null>();
  function candidate(i: number, rx: number, rz: number): Placement | null {
    const id = i + ":" + rx + ":" + rz;
    if (cache.has(id)) return cache.get(id)!;
    const { s, r } = layers[i],
      n = s.spacing / 16,
      edge = Math.ceil((r + s.blend + 1) / 16);
    const random = (k: number) => hash(key, rx, rz, 100 + i * 8 + k);
    if (s.startingSite && rx === 0 && rz === 0) {
      const center = (edge + 1) * 16 + 8;
      return {
        x: center,
        z: center,
        y: Math.max(t.sea + 4, Math.round(raw(center, center))) + 1,
        radius: r,
        blend: s.blend,
        turns: 0,
        template: s.variants[0],
        residents: s.residents,
      };
    }
    const x = (rx * n + edge + (random(0) % (n - 2 * edge))) * 16 + 8;
    const z = (rz * n + edge + (random(1) % (n - 2 * edge))) * 16 + 8;
    let result: Placement | null = null;
    if (
      random(2) / 4294967296 < s.chance &&
      Math.max(Math.abs(x - 8), Math.abs(z - 8)) > r + s.blend + 14
    ) {
      const h = Math.round(raw(x, z));
      if (h > t.sea && (!s.biomes.length || s.biomes.includes(biome(x, z, h).id))) {
        const levels = [-r, 0, r].flatMap((a) => [-r, 0, r].map((b) => raw(x + a, z + b)));
        if (Math.max(...levels) - Math.min(...levels) <= s.maxSlope)
          result = {
            x,
            y: h + 1,
            z,
            template: s.variants[random(3) % s.variants.length],
            turns: random(4) % 4,
            radius: r,
            residents: s.residents,
            blend: s.blend,
          };
      }
    }
    if (cache.size >= 512) cache.clear();
    cache.set(id, result);
    return result;
  }
  function sites(cx: number, cz: number) {
    const out: Placement[] = [];
    outer: for (const { s, i } of layers) {
      const p = candidate(i, Math.floor((cx * 16) / s.spacing), Math.floor((cz * 16) / s.spacing));
      if (!p) continue;
      const range = p.radius + p.blend;
      if (Math.max(Math.abs(cx * 16 + 8 - p.x), Math.abs(cz * 16 + 8 - p.z)) > range + 8) continue;
      for (let j = 0; j < i; j++) {
        const a = layers[j],
          d = range + a.r + a.s.blend;
        for (
          let x = Math.floor((p.x - d) / a.s.spacing);
          x <= Math.floor((p.x + d) / a.s.spacing);
          x++
        )
          for (
            let z = Math.floor((p.z - d) / a.s.spacing);
            z <= Math.floor((p.z + d) / a.s.spacing);
            z++
          ) {
            const q = candidate(j, x, z);
            if (q && Math.max(Math.abs(q.x - p.x), Math.abs(q.z - p.z)) <= d) continue outer;
          }
      }
      out.push(p);
    }
    return out;
  }
  function column(
    x: number,
    z: number,
    nearby = sites(Math.floor(x / 16), Math.floor(z / 16)),
  ): Column {
    let y = raw(x, z);
    function pad(d: number, r: number, b: number, h: number) {
      if (d < r + b) y = mix(h, y, fade(clamp((d - r) / b)));
    }
    if (world.portal) pad(Math.max(Math.abs(x - 8), Math.abs(z - 8)), 4, 10, t.sea + 6);
    for (const p of nearby)
      pad(Math.max(Math.abs(x - p.x), Math.abs(z - p.z)), p.radius, p.blend, p.y - 1);
    y = Math.round(y);
    const b = biome(x, z, y);
    const steep =
      b.cliff &&
      Math.abs(raw(x + 1, z) - raw(x - 1, z)) + Math.abs(raw(x, z + 1) - raw(x, z - 1)) > 5;
    const surface = steep ? b.cliff! : b.beach && Math.abs(y - t.sea) <= 2 ? b.beach : b.surface;
    return { height: y, biome: b.id, surface, soil: steep ? surface : b.soil, ice: b.ice };
  }
  function cave(x: number, y: number, z: number) {
    if (!t.caves || y < 4 || y > t.sea - 6) return false;
    const k = Math.floor(y / 12);
    return (
      Math.abs(mix(noise(x, z, 35, 200 + k), noise(x, z, 35, 201 + k), fade(y / 12 - k))) < t.caves
    );
  }
  function* flora(cx: number, cz: number, cols: Column[], nearby: Placement[]): Generator<Write> {
    const ox = cx * 16,
      oz = cz * 16,
      used: { x: number; z: number; r: number }[] = [];
    for (const [i, s] of world.groves.entries()) {
      const density = clamp(0.65 + noise(ox + 8, oz + 8, 74, 300 + i));
      for (let a = 0; a < s.attempts; a++) {
        const rand = (b: number) => hash(key, cx, cz, -1000000 - i * 256 - a * 8 - b);
        if (rand(0) / 4294967296 >= density * s.chance) continue;
        const v = s.variants[rand(1) % s.variants.length],
          r = footprint(v),
          size = 16 - 2 * r;
        const x = r + (rand(2) % size),
          z = r + (rand(3) % size),
          wx = x + ox,
          wz = z + oz;
        const c = cols[z * 16 + x],
          y = c.height;
        if (
          y <= t.sea ||
          (s.biomes.length && !s.biomes.includes(c.biome)) ||
          (world.portal && Math.max(Math.abs(wx - 8), Math.abs(wz - 8)) <= r + 5) ||
          nearby.some((p) => Math.max(Math.abs(wx - p.x), Math.abs(wz - p.z)) <= r + p.radius) ||
          used.some((p) => Math.max(Math.abs(x - p.x), Math.abs(z - p.z)) <= r + p.r)
        )
          continue;
        let ok = true;
        for (let u = -r; u <= r; u++)
          for (let b = -r; b <= r; b++)
            if (Math.abs(cols[(z + b) * 16 + x + u].height - y) > s.maxSlope) ok = false;
        if (!ok) continue;
        used.push({ x, z, r });
        yield {
          kind: "structure",
          name: piece(v.name, rand(4) % 4, 0, 0),
          at: [wx - r, y + 1, wz - r],
        };
      }
    }
  }
  function* plan(cx: number, cz: number): Generator<Write> {
    const ox = cx * 16,
      oz = cz * 16,
      nearby = sites(cx, cz);
    const cols = Array.from({ length: 256 }, (_, i) =>
      column(ox + (i % 16), oz + (i >> 4), nearby),
    );
    const groups = new Map<BlockId, Point[]>();
    function add(block: BlockId, p: Point) {
      if (!groups.has(block)) groups.set(block, []);
      groups.get(block)!.push(p);
    }
    // Join neighbouring 4x4 foundations. A one-block height difference costs at most
    // one extra layer of sparse points. Bound each fill so a tick's budget stays useful.
    const bases = Array.from({ length: 16 }, (_, i) => {
      const start = (i % 4) * 4 + (i >> 2) * 64;
      let h = Infinity;
      for (let j = 0; j < 16; j++) h = Math.min(h, cols[start + (j % 4) + (j >> 2) * 16].height);
      return h - 3;
    });
    let covered = 0;
    for (let i = 0; i < 16; i++) {
      if (covered & (1 << i)) continue;
      let mask = 1 << i,
        base = bases[i],
        top = base,
        width = 1,
        depth = 1;
      function extend(row: boolean) {
        const nextWidth = width + Number(!row),
          nextDepth = depth + Number(row);
        if ((i % 4) + nextWidth > 4 || (i >> 2) + nextDepth > 4) return false;
        let next = mask,
          low = base,
          high = top;
        for (let j = 0; j < (row ? width : depth); j++) {
          const index = i + (row ? depth * 4 + j : width + j * 4);
          if (covered & (1 << index)) return false;
          next |= 1 << index;
          low = Math.min(low, bases[index]);
          high = Math.max(high, bases[index]);
        }
        if (high - low > 1 || (low + 1) * 16 * nextWidth * nextDepth > 4096) return false;
        mask = next;
        base = low;
        top = high;
        width = nextWidth;
        depth = nextDepth;
        return true;
      }
      while (extend(false) || extend(true)) {
        /* grow until both axes are blocked */
      }
      covered |= mask;
      for (let j = i; j < 16; j++) if (mask & (1 << j)) bases[j] = base;
      const x = ox + (i % 4) * 4,
        z = oz + (i >> 2) * 4;
      yield {
        kind: "fill",
        block: t.rock,
        from: [x, 0, z],
        to: [x + width * 4 - 1, base, z + depth * 4 - 1],
      };
    }
    for (let dz = 0; dz < 16; dz += 4)
      for (let dx = 0; dx < 16; dx += 4) {
        const ids = Array.from({ length: 16 }, (_, i) => dx + (i % 4) + (dz + (i >> 2)) * 16);
        const base = bases[dz + (dx >> 2)];
        for (const i of ids) {
          const c = cols[i],
            x = ox + (i % 16),
            z = oz + (i >> 4),
            h = c.height;
          if (t.caves) {
            let left = noise(x, z, 35, 200);
            for (let start = 0; start <= Math.min(base, h - 4, t.sea - 6); start += 12) {
              const right = noise(x, z, 35, 201 + start / 12);
              for (
                let y = Math.max(4, start);
                y <= Math.min(start + 11, base, h - 4, t.sea - 6);
                y++
              )
                if (Math.abs(mix(left, right, fade((y - start) / 12))) < t.caves)
                  add("minecraft:air", [x, y, z]);
              left = right;
            }
          }
          for (let y = base + 1; y <= Math.max(h, t.sea); y++) {
            if (y <= h - 4 && cave(x, y, z)) continue;
            add(
              y > h
                ? y === t.sea && c.ice
                  ? c.ice
                  : t.liquid
                : y === h
                  ? c.surface
                  : y > h - 3
                    ? c.soil
                    : t.rock,
              [x, y, z],
            );
          }
        }
      }
    for (const [block, points] of groups)
      for (let i = 0; i < points.length; i += 1024)
        yield { kind: "points", block, points: points.slice(i, i + 1024) };
    for (const [fi, f] of world.features.entries()) {
      const chosen = new Map<number, Point>();
      for (let a = 0; a < f.attempts; a++) {
        const rand = (i: number) => hash(key, cx, cz, 10000 + fi * 100000 + a * 512 + i);
        let x = rand(0) % 16,
          z = rand(1) % 16,
          y = f.minY + (rand(2) % (f.maxY - f.minY + 1));
        for (let step = 0; step < f.size; step++) {
          const c = cols[z * 16 + x],
            wx = ox + x,
            wz = oz + z;
          if (!f.biomes.length || f.biomes.includes(c.biome)) {
            const above = f.kind === "scatter",
              h = above ? c.height + 1 : y;
            const ok = above
              ? c.height >= Math.max(t.sea, f.minY) &&
                c.height <= f.maxY &&
                (!world.portal || Math.max(Math.abs(wx - 8), Math.abs(wz - 8)) > 5) &&
                !nearby.some((p) => Math.max(Math.abs(wx - p.x), Math.abs(wz - p.z)) <= p.radius)
              : y >= f.minY && y <= f.maxY && y <= c.height - 4 && !cave(wx, y, wz);
            if (ok) chosen.set(h * 256 + z * 16 + x, [wx, h, wz]);
          }
          const dir = rand(step + 3) % (f.kind === "ore" ? 6 : 4);
          x += +(dir === 0) - +(dir === 1);
          z += +(dir === 2) - +(dir === 3);
          y += +(dir === 4) - +(dir === 5);
          if (x < 0 || x >= 16 || z < 0 || z >= 16) break;
        }
      }
      const points = [...chosen.values()];
      for (let i = 0; i < points.length; i += 1024)
        yield { kind: "points", block: f.block, points: points.slice(i, i + 1024) };
    }
    yield* flora(cx, cz, cols, nearby);
    for (const p of nearby) {
      const dx = cx - Math.floor(p.x / 16),
        dz = cz - Math.floor(p.z / 16);
      const intersects = p.template.boxes.some((b) => {
        const { from: a, to: c } = rotate(b, p.turns);
        return (
          a[0] <= dx * 16 + 7 && c[0] >= dx * 16 - 8 && a[2] <= dz * 16 + 7 && c[2] >= dz * 16 - 8
        );
      });
      if (intersects)
        yield {
          kind: "structure",
          name: piece(p.template.name, p.turns, dx, dz),
          at: [ox, p.y, oz],
        };
    }
    if (cx === 0 && cz === 0 && world.portal) {
      const y = t.sea + 6;
      yield { kind: "fill", block: t.rock, from: [6, y, 6], to: [11, y, 10] };
      for (const x of [7, 10])
        yield { kind: "fill", block: world.portal.frame, from: [x, y, 8], to: [x, y + 4, 8] };
      for (const h of [y, y + 4])
        yield { kind: "fill", block: world.portal.frame, from: [8, h, 8], to: [9, h, 8] };
    }
  }
  return { column, sites, plan, noise, cave };
}
