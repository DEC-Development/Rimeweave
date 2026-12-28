import { growth } from "./growth.mts";
import type { BlockId, Habitat, WorldDefinition, Regions, Point, Template, Box } from "../worldgen.mts";
export interface Column {
  /** Terrain height before carving. An entrance cuts through the roof up to this height. */
  height: number;
  floorY: number;
  sealFrom: number;
  habitat?: Habitat;
  caveTop: number;
  entrance: boolean;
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
  outline?: readonly number[];
  depth?: number;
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
function assetEnd({ at, size }: NonNullable<Template["assets"]>[number]): Point {
  return [at[0] + size[0] - 1, at[1] + size[1] - 1, at[2] + size[2] - 1];
}
export function footprint(t: Template) {
  let radius = 0;
  function include([x, , z]: Point) {
    radius = Math.max(radius, Math.abs(x), Math.abs(z));
  }
  if (t.external) { include(t.external.from); include(t.external.to); }
  for (const b of t.boxes) { include(b.from); include(b.to); }
  for (const a of t.assets ?? []) { include(a.at); include(assetEnd(a)); }
  return radius;
}
/** Each 16-wide shard is owned by a single chunk, even at negative coordinates. */
export function assetChunks(t: Template): [number, number][] {
  const chunks = new Map<string, [number, number]>();
  function add(from: Point, to: Point) {
    for (let x = Math.floor((8 + from[0]) / 16); x <= Math.floor((8 + to[0]) / 16); x++)
      for (let z = Math.floor((8 + from[2]) / 16); z <= Math.floor((8 + to[2]) / 16); z++)
        chunks.set(x + "," + z, [x, z]);
  }
  if (t.external) add(t.external.from, t.external.to);
  for (const a of t.assets ?? []) add(a.at, assetEnd(a));
  for (const b of t.boxes) add(b.from, b.to);
  return [...chunks.values()];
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
/** Tight octagonal support around the parts that reach the surface. Buried
 * corridors must not turn the entire hillside above them into a plaza. */
export function foundation(v: Template, turns: number, depth: number) {
  const bounds = Array<number>(8).fill(0);
  function include([x, , z]: Point, [a, , b]: Point) {
    const extent = [-x, a, -z, b, -x - z, a + b, a - z, b - x];
    for (let i = 0; i < 8; i++) bounds[i] = Math.max(bounds[i], extent[i]);
  }
  if (v.external) include(v.external.from, v.external.to);
  for (const box of v.boxes) {
    if (box.to[1] < depth - 2 || (v.assets && box.from[1] > depth + 1)) continue;
    const { from, to } = rotate(box, turns);
    include(from, to);
  }
  for (const a of v.assets ?? []) {
    const to = assetEnd(a);
    // Floating satellites reserve their own space without levelling the terrain below.
    if (a.at[1] <= depth + 1 && to[1] >= depth - 2) include(a.at, to);
  }
  return bounds;
}
function margin(p: Placement, x: number, z: number) {
  const a = x - p.x, b = z - p.z, o = p.outline;
  if (!o) return Math.max(Math.abs(a), Math.abs(b)) - p.radius;
  const diagonal = Math.max(-a-b-o[4], a+b-o[5], a-b-o[6], b-a-o[7]);
  return Math.max(-a-o[0], a-o[1], -b-o[2], b-o[3], diagonal * Math.SQRT1_2);
}
/** Warp a repeating Voronoi diagram in world space. Blend relief across all neighbours,
 * including three-way junctions. The same coordinates drive the player ambience. */
const divides = new WeakMap<Regions, ReturnType<typeof landformSegments>>();
export function sampleRegion(regions: Regions, x: number, z: number) {
  let crests = divides.get(regions);
  if (!crests) {
    crests = landformSegments(regions).filter(s => !s.river && Math.max(s.start, s.end) > 24);
    divides.set(regions, crests);
  }
  return regionAt(regions, x, z, crests);
}
function regionAt(regions: Regions, x: number, z: number, crests?: ReturnType<typeof landformSegments>) {
  const bend = regions.size / 48;
  const u = x + bend * Math.sin(z / 213 + x / 488) + 23 * Math.sin(z / 43) + 6 * Math.sin((x + z) / 13);
  const v = z + bend * Math.sin(x / 177 - z / 455) + 19 * Math.sin(x / 37) + 7 * Math.sin((z - x) / 15);
  const wrap = (d: number) => d - regions.size * Math.round(d / regions.size);
  // A divide biases climate towards the centre on this side. Saddles let the two
  // climates mix. Keep uplift independent so this never creates a vertical step.
  let across = 0, south = 0, strength = 0;
  if (crests?.length) {
    const a = wrap(x), b = wrap(z);
    for (const s of crests) {
      if (a < s.left || a > s.right || b < s.top || b > s.bottom) continue;
      const f = clamp(((a - s.x0) * s.dx + (b - s.z0) * s.dz) / s.length2);
      const dx = a - s.x0 - f * s.dx, dz = b - s.z0 - f * s.dz, dist = Math.sqrt(dx * dx + dz * dz);
      const d = dist / mix(s.radius, s.width, f);
      if (d >= 1) continue;
      const w = clamp((mix(s.start, s.end, f) - 24) / 64) * (1 - d * d) ** 2;
      const push = 255 * w / (dist + 40);
      across += dx * push;
      south += dz * push;
      strength += w;
    }
  }
  across /= Math.max(1, strength);
  south /= Math.max(1, strength);
  let best = Infinity, second = Infinity, total = 0, height = 0;
  let first = regions.centers[0], next = first;
  for (const c of regions.centers) {
    const dx = wrap(u - c.x), dz = wrap(v - c.z);
    const sq = strength ? wrap(dx + across) ** 2 + wrap(dz + south) ** 2 : dx * dx + dz * dz;
    const falloff = 1 + (dx * dx + dz * dz) / (regions.size / 9) ** 2;
    const weight = 1 / (falloff * falloff * falloff);
    total += weight;
    height += weight * c.uplift;
    if (sq < best) {
      second = best;
      next = first;
      best = sq;
      first = c;
    } else if (sq < second) {
      second = sq;
      next = c;
    }
  }
  return { biome: first.biome, adjacent: next.biome, gap: Math.sqrt(second) - Math.sqrt(best), uplift: height / total, windward: south / 180 };
}

/** Unroll the shortest path across a period boundary once, for both samplers. */
export function landformSegments(regions?: Regions) {
  if (!regions) return [];
  const { size, ridges = [], rivers = [] } = regions;
  const wrap = (d: number) => d - size * Math.round(d / size);
  const shifts = [-size, 0, size];
  return [...ridges, ...rivers].flatMap(path => path.slice(1).flatMap(([x, z, width, rise], i) => {
    const [a, b, radius, start] = path[i];
    const dx = wrap(x - a), dz = wrap(z - b), reach = Math.max(width, radius);
    const length2 = dx * dx + dz * dz;
    return shifts.flatMap(sx => shifts.flatMap(sz => {
      const x0 = a + sx, z0 = b + sz;
      const left = Math.min(x0, x0 + dx) - reach, right = Math.max(x0, x0 + dx) + reach;
      const top = Math.min(z0, z0 + dz) - reach, bottom = Math.max(z0, z0 + dz) + reach;
      if (left > size / 2 || right < -size / 2 || top > size / 2 || bottom < -size / 2) return [];
      return [{ x0, z0, dx, dz, length2, left, right, top, bottom, radius, width,
        river: rise === undefined, start: start ?? 0, end: rise ?? 0 }];
    }));
  }));
}

/** Stateless world-coordinate sampling. Region planning never consults neighbouring chunks. */
export function createGenerator(world: WorldDefinition, seed: string, hasBlock?: (id: string) => boolean) {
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
  const segments = landformSegments(t.regions);
  const shaped = t.regions?.centers.some(c => c.landform !== undefined);
  const mapped = shaped || segments.length > 0;
  const habitats = world.groves.some(g => g.habitat) || world.features.some(f => f.habitat) || world.structures.some(s => s.habitat);
  // Volcanic cones have a depressed centre and a broad rim above the outer slopes.
  function caldera(u: number, v: number) {
    const span = 318 * t.scale;
    const x = u / span, z = v / span;
    let top = 0;
    for (let i = Math.floor(x) - 1; i <= Math.floor(x) + 1; i++)
      for (let j = Math.floor(z) - 1; j <= Math.floor(z) + 1; j++) {
        const n = hash(key, i, j, 32);
        const dx = x - i - 0.1 - (n & 1023) / 1280, dz = z - j - 0.1 - ((n >>> 10) & 1023) / 1280;
        const strength = (n >>> 20) / 4096;
        const d = (dx * dx + dz * dz) / 0.36;
        if (d >= 1) continue;
        const r = Math.sqrt(d);
        const profile = (1 - d) ** 2 * (0.36 + 0.64 * fade(clamp(r * 2.6)));
        top = Math.max(top, profile * (32 + 36 * strength));
      }
    return top;
  }
  function regionalRelief(x: number, z: number, u: number, v: number, rise: number) {
    const { size, centers } = t.regions!;
    const mass = noise(u, v, 166, 29) + 0.16 * noise(u, v, 73, 30);
    const spine = 1 / (1 + 2 * noise(u, v, 147, 31) ** 2);
    // Blend local slopes as well as the skyline. Sample in world space so the
    // river warp cannot compress a stretch of hills into a row of spikes.
    const roll = noise(x, z, 36, 34), grain = noise(x, z, 15, 35);
    const wrap = (d: number) => d - size * Math.round(d / size);
    let sum = 0, total = 0;
    // Blend the actual profiles, including all neighbours at a junction. The surface patch never selects a height.
    for (const c of centers) {
      const d = (wrap(u - c.x) ** 2 + wrap(v - c.z) ** 2) / (size * 0.31) ** 2;
      if (d >= 1) continue;
      const weight = (1 - d) ** 6;
      let height = rise + 1.8 * roll;
      switch (c.landform) {
        case "alpine": height = rise * (1.02 + 0.12 * spine) + 9 * mass + (5 + 4 * clamp(rise / 80)) * roll + 1.4 * grain; break;
        case "mesa": {
          const bench = rise + mass * 14;
          height = 0.59 * rise + 13 * fade(clamp(bench / 33)) + 16 * fade(clamp((bench - 38) / 33)) +
            9 * (fade(clamp(0.5 + 0.8 * roll)) - 0.5) + 0.8 * grain;
          break;
        }
        case "karst": {
          // Let the shelf span several chunks, with broad valleys between limestone uplands.
          const shelf = noise(u, v, 155, 33) + 0.23 * mass;
          height = 0.72 * rise + (32 + 9 * spine) * fade(clamp((shelf + 0.12) / 1.12)) + 6 * roll + 1.35 * grain;
          break;
        }
        case "caldera": height = rise * 0.71 + caldera(mix(x, u, 0.45), mix(z, v, 0.45)) + 8 * roll + 2.3 * grain; break;
        case "dunes": {
          const wind = (0.83 * u + 0.47 * v) / (27 * t.scale) + 1.6 * mass;
          height = rise * 0.45 + (8 + 4 * spine) * Math.cos(wind) ** 2 + 9 * mass +
            2.8 * Math.cos((0.83 * x + 0.47 * z) / 8 + 2 * mass + roll);
          break;
        }
        case "terraces": height = 0.74 * rise + 9 * fade(clamp((mass + 0.45) / 0.64)) +
          11 * fade(clamp((mass - 0.22) / 0.69)) + 5 * (fade(clamp(0.5 + roll)) - 0.5) + 0.8 * grain; break;
        case "crags": height = 0.86 * rise + 21 * spine ** 2 + 12 * mass + 12 * roll + 2.7 * grain; break;
        case "basin": height = 0.63 * rise + 24 * fade(clamp((rise + 14 * mass - 9) / 63)) + 2.5 * roll + 0.55 * grain; break;
      }
      sum += weight * (height - rise);
      total += weight;
    }
    return rise + sum / Math.max(0.002, total);
  }
  function relief(x: number, z: number, uplift: number) {
    // Bend the whole drainage network together. Only the paths repeat, not the local detail.
    const u = x + t.warp * (2 * noise(x, z, 253, 14) + 0.25 * noise(x, z, 96, 18));
    const v = z + t.warp * (2 * noise(x, z, 253, 15) + 0.25 * noise(x, z, 96, 19));
    const size = t.regions!.size, a = u - size * Math.round(u / size), b = v - size * Math.round(v / size);
    let rise = 0, bank = 1;
    for (const s of segments) {
      if (a < s.left || a > s.right || b < s.top || b > s.bottom) continue;
      const dx = a - s.x0, dz = b - s.z0;
      const f = clamp((dx * s.dx + dz * s.dz) / s.length2);
      const d = Math.sqrt((dx - f * s.dx) ** 2 + (dz - f * s.dz) ** 2) / mix(s.radius, s.width, f);
      if (d >= 1) continue;
      // Both the crest and foot have zero cross-slope. Intersecting ridges share one crest.
      if (s.river) bank = Math.min(bank, d);
      else rise = Math.max(rise, mix(s.start, s.end, f) * (1 - d * d) ** 2);
    }
    const detail = 0.55 * noise(x, z, 16, 6);
    const hills = 11 * noise(u, v, 363, 1) + 5 * noise(u, v, 113, 2) + 2 * noise(u, v, 47, 5) + detail;
    if (rise > 0) rise *= 0.96 + 0.08 * noise(u, v, 184, 22);
    if (shaped) rise = regionalRelief(x, z, u, v, rise);
    let h = t.sea + 8 + uplift + t.relief * (hills + rise);
    if (bank < 1) {
      // Spread the climb over the full valley. A ridge crossing still cuts a canyon.
      const bed = t.sea - 4 + 9 * fade(clamp(bank / 0.3)) + 1.6 * noise(u, v, 88, 4) + detail;
      const slope = clamp((bank - 0.12) / 0.88);
      h = mix(Math.min(h, bed), h, slope * slope * (3 - 2 * slope));
    }
    // A 4 × 4 foundation must still fit the 4096-block write budget at the summit.
    if (shaped) return h > 220 ? 220 + 32 * (h - 220) / (h - 188) : Math.max(6, h);
    return h > 158 ? 158 + 22 * (h - 158) / (h - 136) : Math.max(6, h);
  }
  function raw(x: number, z: number) {
    const uplift = t.regions ? regionAt(t.regions, x, z).uplift : 0;
    if (mapped) return relief(x, z, uplift);
    if (t.warp) {
      const u = x;
      x += noise(x, z, 86, 14) * t.warp;
      z += noise(u, z, 86, 15) * t.warp;
    }
    const land = noise(x, z, 205, 1),
      erosion = noise(x, z, 125, 2);
    const ridge = 1 - Math.abs(noise(x, z, 102, 3));
    const river = 1 - fade(clamp(Math.abs(noise(x, z, 160, 4)) / (t.regions ? 0.16 : 0.075)));
    const h =
      t.sea +
      8 + uplift +
      t.relief *
        (land * 26 +
          ridge ** 3 * clamp(0.46 - erosion) * 32 +
          noise(x, z, 36, 5) * 5 +
          noise(x, z, 12, 6) * 1.7);
    // Let streams form valleys in the uplands instead of slicing every ridge to sea level.
    const bed = t.regions ? Math.max(t.sea - 3, h - 15) : t.sea - 3;
    return Math.max(6, Math.min(180, mix(h, Math.min(bed, h), river)));
  }
  const climates = new Map(world.biomes.map(b => [b.id, b]));
  function biome(x: number, z: number, y: number, zone = t.regions && sampleRegion(t.regions, x, z)) {
    if (zone) {
      if (mapped) {
        const here = climates.get(zone.biome)!;
        if (zone.gap >= 300) return here;
        const there = climates.get(zone.adjacent)!;
        // Let snow and rock follow high spurs, and floodplain vegetation follow the river.
        const elevation = (y - t.sea - 8) / 32;
        const bias = Math.abs(elevation - here.elevation) - Math.abs(elevation - there.elevation);
        // Keep one signed offset on both sides, even when the nearest centres swap order.
        const patch = 102 * noise(x, z, 44, 16) + 54 * noise(x, z, 11, 25) + 21 * noise(x, z, 3, 26);
        const offset = 55 * Math.max(-2, Math.min(2, bias)) + (here.id < there.id ? patch : -patch);
        return zone.gap < offset ? there : here;
      }
      return climates.get(zone.gap < noise(x, z, 7, 16) * 13 ? zone.adjacent : zone.biome)!;
    }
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
  const shards = new Map<Template, Set<string>>();
  for (const s of world.structures) for (const v of s.variants)
    if (v.external || v.assets?.length) shards.set(v, new Set(assetChunks(v).map(([x, z]) => x + "," + z)));
  const layers = world.structures.map((s, i) => ({
    s,
    i,
    r: Math.max(...s.variants.map(footprint)),
    center: t.regions?.centers.find(pt => pt.biome === s.region),
    enabled: s.variants.every(v => !v.external || hasBlock?.(v.external.provider)),
    outlines: t.regions && s.variants.map(v => (v.external || v.assets?.length ? [0] : [0, 1, 2, 3]).map(n => foundation(v, n, s.depth ?? 0))),
  }));
  function cell(i: number, v: number, axis: "x" | "z") {
    const { center, s } = layers[i];
    return Math.floor((v + (center ? s.spacing / 2 - center[axis] : 0)) / s.spacing);
  }
  const cache = new Map<string, Placement | null>();
  function candidate(i: number, rx: number, rz: number): Placement | null {
    if (!layers[i].enabled) return null;
    const id = i + ":" + rx + ":" + rz;
    if (cache.has(id)) return cache.get(id)!;
    const { s, r, center, outlines } = layers[i],
      n = s.spacing / 16,
      edge = Math.ceil((r + s.blend + 1) / 16);
    const random = (k: number) => hash(key, rx, rz, 100 + i * 8 + k);
    const start = s.startingSite && rx === 0 && rz === 0;
    const variant = start ? 0 : random(3) % s.variants.length;
    const turns = start || s.variants[variant].external || s.variants[variant].assets?.length ? 0 : random(4) % 4;
    const site = (x: number, z: number, h: number): Placement => ({
      x, z, y: h + 1 - (s.depth ?? 0), depth: s.depth, radius: r, blend: s.blend,
      turns, template: s.variants[variant], outline: outlines?.[variant][turns], residents: s.residents,
    });
    function slope(x: number, z: number) {
      let low = Infinity, high = -Infinity;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
        const h = raw(x + a * r, z + b * r);
        low = Math.min(low, h);
        high = Math.max(high, h);
      }
      return high - low;
    }
    let result: Placement | null = null;
    if (center) {
      const span = (t.regions?.searchRadius ?? 0) / 16;
      const offset = (salt: number) => ((random(10000 + salt) % (2 * span + 1)) - span) * 16;
      let best = Infinity;
      // Score the entire footprint. Keep the centre as a last resort even on flooded terrain.
      for (let a = 0; a < (span ? 13 : 1); a++) {
        const x = rx * s.spacing + center.x + (a ? offset(a * 2) : 0);
        const z = rz * s.spacing + center.z + (a ? offset(a * 2 + 1) : 0);
        const h = Math.round(raw(x, z));
        if (a && biome(x, z, h).id !== center.biome) continue;
        const target = s.waterDepth ? t.sea - s.waterDepth : Math.min(s.maxSurfaceY ?? 180, Math.max(t.sea + 4, h));
        const score = slope(x, z) + 2 * Math.abs(target - h);
        if (score < best) {
          result = site(x, z, target);
          best = score;
        }
      }
    } else if (start) {
      const c = (edge + 1) * 16 + 8;
      result = site(c, c, Math.min(180, Math.max(t.sea + 4, Math.round(raw(c, c)))));
    } else if (random(2) / 4294967296 < s.chance) {
      let best = Infinity;
      // Retry within this cell, never across its reserved border. Roll rarity only once.
      for (const k of t.regions ? [0, 20000, 30000] : [0]) {
        const x = (rx * n + edge + random(k) % (n - 2 * edge)) * 16 + 8;
        const z = (rz * n + edge + random(k + 1) % (n - 2 * edge)) * 16 + 8;
        if (Math.max(Math.abs(x - 8), Math.abs(z - 8)) <= r + s.blend + 14) continue;
        const h = Math.round(raw(x, z));
        if (s.waterDepth ? h >= t.sea : h <= t.sea || h > 180) continue;
        if (s.biomes.length && !s.biomes.includes(biome(x, z, h).id)) continue;
        const grade = slope(x, z);
        if (grade > s.maxSlope) continue;
        const target = s.waterDepth ? t.sea - s.waterDepth : h;
        // Inhabited sites favour level ground and the requested local habitat.
        const score = grade + Math.abs(target - h) + (s.habitat && column(x, z, []).habitat !== s.habitat ? 18 : 0);
        if (score < best) { result = site(x, z, target); best = score; }
        if (!s.habitat && !s.waterDepth) break;
      }
    }
    if (cache.size >= 512) cache.clear();
    cache.set(id, result);
    return result;
  }
  function sites(cx: number, cz: number) {
    const out: Placement[] = [];
    outer: for (const { s, i } of layers) {
      const p = candidate(i, cell(i, cx * 16 + 8, "x"), cell(i, cz * 16 + 8, "z"));
      if (!p) continue;
      const range = p.radius + p.blend;
      if (Math.max(Math.abs(cx * 16 + 8 - p.x), Math.abs(cz * 16 + 8 - p.z)) > range + 8) continue;
      for (let j = 0; j < i; j++) {
        const a = layers[j],
          d = range + a.r + a.s.blend;
        for (
          let x = cell(j, p.x - d, "x");
          x <= cell(j, p.x + d, "x");
          x++
        )
          for (
            let z = cell(j, p.z - d, "z");
            z <= cell(j, p.z + d, "z");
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
  function grade(x: number, z: number, y: number, nearby: Placement[]) {
    if (world.portal) {
      const d = t.regions ? Math.hypot(x - 8, z - 8) : Math.max(Math.abs(x - 8), Math.abs(z - 8));
      y = mix(t.sea + 6, y, fade(clamp((d - 4) / (t.regions ? 28 : 10))));
    }
    for (const p of nearby) {
      const d = margin(p, x, z);
      if (d < p.blend) {
        const u = clamp(d / p.blend);
        const edge = t.regions ? u + 0.52 * u * (1 - u) * noise(x, z, 22, 17) : u;
        y = mix(p.y + (p.depth ?? 0) - 1, y, fade(clamp(edge)));
      }
    }
    return Math.round(y);
  }
  function floorAt(x: number, z: number, y: number, nearby: Placement[]) {
    if (!t.undergroundDepth) return 0;
    let floor = y - t.undergroundDepth;
    // The buried part of a landmark can extend beyond its surface outline.
    for (const p of nearby)
      if (Math.max(Math.abs(x - p.x), Math.abs(z - p.z)) <= p.radius) floor = Math.min(floor, p.y - 5);
    return Math.max(0, floor);
  }
  function column(
    x: number,
    z: number,
    nearby = sites(Math.floor(x / 16), Math.floor(z / 16)),
  ): Column {
    const zone = t.regions && sampleRegion(t.regions, x, z);
    const y = grade(x, z, mapped ? relief(x, z, zone!.uplift) : raw(x, z), nearby);
    const floorY = floorAt(x, z, y, nearby);
    let sealFrom = floorY;
    const b = biome(x, z, y, zone);
    let caveTop = Math.min(y - 4, t.sea - 6), entrance = false, slope = 0;
    let upland = false;
    if ((t.caverns ?? 0) > 0 && t.caves > 0) {
      upland = y >= t.sea + 5 && (!world.portal || Math.max(Math.abs(x - 8), Math.abs(z - 8)) > 32);
      // Keep entrances off the grading apron. Outside the template itself, deep
      // tunnels can still meet the passages that end at its perimeter.
      for (const p of nearby) {
        const distance = Math.max(Math.abs(x - p.x), Math.abs(z - p.z));
        if (distance > p.radius + p.blend) continue;
        upland = false;
        if (distance <= p.radius) caveTop = Math.min(caveTop, p.y - 5);
      }
    }
    if (b.cliff || upland || floorY || habitats) {
      const east = raw(x + 1, z), west = raw(x - 1, z), south = raw(x, z + 1), north = raw(x, z - 1);
      if (floorY) {
        // Seal vertical faces down to the next column, including across a chunk boundary.
        const bottom = (a: number, b: number, h: number) => floorAt(a, b, grade(a, b, h, nearby), nearby);
        sealFrom = Math.min(floorY, 1 + Math.min(bottom(x + 1, z, east), bottom(x - 1, z, west),
          bottom(x, z + 1, south), bottom(x, z - 1, north)));
      }
      slope = Math.abs(east - west) + Math.abs(south - north);
      if (upland && Math.min(east, west, south, north) > t.sea + 1) {
        caveTop = y - 4;
        // Expose only a two-block-high passage, favouring patches along hillsides.
        entrance = noise(x + 31, z - 23, 19, 650) > 0.52 - 0.24 * clamp(slope / 4) &&
          tunnel(x, caveTop, z) && tunnel(x, caveTop - 1, z);
      }
    }
    // Long sheltered belts break up into smaller openings. The same field colours the soil.
    const shelter = habitats ? 0.64 * (zone?.windward ?? 0) + noise(x, z, 139, 654) + 0.42 * noise(x, z, 51, 655) + 0.16 * noise(x, z, 15, 656) : 0;
    const habitat = !habitats ? undefined : y <= t.sea + 7 + 5 * shelter ? "bank" :
      y > t.sea + 78 + 22 * shelter ? "ridge" : slope > 0.65 + 0.39 * shelter ? "slope" :
      shelter > 0.04 ? "shelter" : "open";
    const scree = mapped && zone!.gap < (shaped ? 46 : 120) && y > t.sea + 2 &&
      slope + noise(x, z, 14, 27) > 0.55 + zone!.gap / 55;
    const steep = b.cliff && slope > (mapped ? 1.65 : 5);
    let surface = scree && !(shaped && steep) ? t.rock : steep ? b.cliff! : b.beach && Math.abs(y - t.sea) <= 2 ? b.beach : b.surface;
    if (b.patches?.length && surface === b.surface && y > t.sea + 2 &&
        (!world.portal || Math.max(Math.abs(x - 8), Math.abs(z - 8)) > 5) && !nearby.some(p => margin(p, x, z) <= 0)) {
      const patch = 0.78 * shelter + noise(x, z, 27, 651) + 0.43 * noise(x, z, 9, 652) + 0.17 * noise(x, z, 3, 653);
      if (patch > 0.29) surface = b.patches[0];
      else if (patch < -0.52 && b.patches[1]) surface = b.patches[1];
    }
    return { height: y, floorY, sealFrom, habitat, caveTop, entrance, biome: b.id, surface, soil: scree || steep || b.patches?.includes(surface) ? surface : b.soil, ice: b.ice };
  }
  function opening(x: number, z: number, k: number) {
    return t.caverns ? t.caverns * fade(clamp((noise(x + 17, z - 13, 61, 600 + k) - 0.05) / 0.64)) : 0;
  }
  function tunnel(x: number, y: number, z: number) {
    const k = Math.floor(y / 12), f = fade((y - k * 12) / 12);
    return Math.abs(mix(noise(x, z, 35, 200 + k), noise(x, z, 35, 201 + k), f)) <
      t.caves + mix(opening(x, z, k), opening(x, z, k + 1), f);
  }
  function cave(x: number, y: number, z: number, c?: Column) {
    if (!t.caves || y < 4) return false;
    if (!c && (t.undergroundDepth || (t.caverns ?? 0) > 0)) c = column(x, z);
    if (c && y < c.floorY + 4) return false;
    if (y > (c?.caveTop ?? t.sea - 6)) return !!c?.entrance && y <= c.height;
    return tunnel(x, y, z);
  }
  const grow = growth(world.groves, key, noise);
  function* flora(cx: number, cz: number, cols: Column[], nearby: Placement[]): Generator<Write> {
    const ox = cx * 16,
      oz = cz * 16,
      used: { x: number; z: number; r: number }[] = [];
    if (grow) {
      const neighbours = new Map<number, Placement[]>(), extra = new Map<number, Column>();
      function localSites(x: number, z: number) {
        const a = (x >> 4) - cx, b = (z >> 4) - cz;
        if (!a && !b) return nearby;
        const index = a + 3 * b;
        let group = neighbours.get(index);
        if (!group) neighbours.set(index, group = sites(cx + a, cz + b));
        return group;
      }
      function sample(x: number, z: number) {
        const a = x - ox, b = z - oz;
        if (a >= 0 && a < 16 && b >= 0 && b < 16) return cols[b * 16 + a];
        const index = b * 64 + a;
        let c = extra.get(index);
        if (!c) extra.set(index, c = column(x, z, localSites(x, z)));
        return c;
      }
      const groups = new Map<BlockId, Point[]>();
      for (const [index, block] of grow(ox, oz, t.sea, !!world.portal, sample, localSites, margin)) {
        if (!groups.has(block)) groups.set(block, []);
        groups.get(block)!.push([ox + (index & 15), index >> 8, oz + ((index >> 4) & 15)]);
      }
      for (const [block, points] of groups) for (let i = 0; i < points.length; i += 1024)
        yield { kind: "points", block, points: points.slice(i, i + 1024) };
    }
    for (const [i, s] of world.groves.entries()) {
      if (s.form) continue;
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
          y <= t.sea || (y > 190 && v.boxes.some(b => y + 1 + b.to[1] > 319)) ||
          (s.biomes.length && !s.biomes.includes(c.biome)) ||
          (world.portal && Math.max(Math.abs(wx - 8), Math.abs(wz - 8)) <= r + 5) ||
          nearby.some((p) => margin(p, wx, wz) <= r) ||
          used.some((p) => Math.max(Math.abs(x - p.x), Math.abs(z - p.z)) <= r + p.r)
        )
          continue;
        let ok = true;
        for (let u = -r; u <= r; u++)
          for (let b = -r; b <= r; b++) {
            const ground = cols[(z + b) * 16 + x + u];
            if (ground.entrance || Math.abs(ground.height - y) > s.maxSlope) ok = false;
          }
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
    const bottoms = new Array<number>(16).fill(0);
    const bases = Array.from({ length: 16 }, (_, i) => {
      const start = (i % 4) * 4 + (i >> 2) * 64;
      let h = Infinity;
      for (let j = 0; j < 16; j++) {
        const c = cols[start + (j % 4) + (j >> 2) * 16];
        h = Math.min(h, c.height);
        if (t.undergroundDepth) bottoms[i] = Math.max(bottoms[i], c.floorY + 1);
      }
      return h - 3;
    });
    let covered = 0;
    for (let i = 0; i < 16; i++) {
      if (covered & (1 << i)) continue;
      let mask = 1 << i,
        bottom = bottoms[i],
        base = bases[i],
        top = base,
        width = 1,
        depth = 1;
      function extend(row: boolean) {
        const nextWidth = width + Number(!row),
          nextDepth = depth + Number(row);
        if ((i % 4) + nextWidth > 4 || (i >> 2) + nextDepth > 4) return false;
        let next = mask,
          start = bottom,
          low = base,
          high = top;
        for (let j = 0; j < (row ? width : depth); j++) {
          const index = i + (row ? depth * 4 + j : width + j * 4);
          if (covered & (1 << index)) return false;
          next |= 1 << index;
          start = Math.max(start, bottoms[index]);
          low = Math.min(low, bases[index]);
          high = Math.max(high, bases[index]);
        }
        if (high - low > 1 || start > low || (low - start + 1) * 16 * nextWidth * nextDepth > 4096) return false;
        bottom = start;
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
      for (let j = i; j < 16; j++) if (mask & (1 << j)) { bases[j] = base; bottoms[j] = bottom; }
      const x = ox + (i % 4) * 4,
        z = oz + (i >> 2) * 4;
      if (bottom <= base) yield {
        kind: "fill",
        block: t.rock,
        from: [x, bottom, z],
        to: [x + width * 4 - 1, base, z + depth * 4 - 1],
      };
    }
    if (t.floor && !t.undergroundDepth) yield { kind: "fill", block: t.floor, from: [ox, 0, oz], to: [ox + 15, 0, oz + 15] };
    for (let dz = 0; dz < 16; dz += 4)
      for (let dx = 0; dx < 16; dx += 4) {
        const ids = Array.from({ length: 16 }, (_, i) => dx + (i % 4) + (dz + (i >> 2)) * 16);
        const index = dz + (dx >> 2), base = bases[index], bottom = bottoms[index];
        for (const i of ids) {
          const c = cols[i],
            x = ox + (i % 16),
            z = oz + (i >> 4),
            h = c.height;
          if (t.floor && t.undergroundDepth) {
            for (let y = c.sealFrom; y <= c.floorY; y++) add(t.floor, [x, y, z]);
            for (let y = c.floorY + 1; y < bottom && y <= base; y++) add(t.rock, [x, y, z]);
          }
          if (t.caves) {
            const top = Math.min(base, c.caveTop), first = Math.floor((c.floorY + 4) / 12);
            let left = noise(x, z, 35, 200 + first), a = opening(x, z, first);
            for (let start = first * 12; start <= top; start += 12) {
              const right = noise(x, z, 35, 201 + start / 12), b = opening(x, z, 1 + start / 12);
              for (let y = Math.max(c.floorY + 4, start); y <= Math.min(start + 11, top); y++) {
                const f = fade((y - start) / 12);
                if (Math.abs(mix(left, right, f)) < t.caves + mix(a, b, f))
                  add("minecraft:air", [x, y, z]);
              }
              left = right;
              a = b;
            }
            // Clear only the part of the roof already written by the shared fill.
            if (c.entrance)
              for (let y = top + 1; y <= base; y++) add("minecraft:air", [x, y, z]);
          }
          for (let y = Math.max(base + 1, c.floorY + 1); y <= Math.max(h, t.sea); y++) {
            if (cave(x, y, z, c)) continue;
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
      if (typeof f.block !== "string") throw Error("Unresolved feature block: " + f.block.id);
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
              h = above ? c.height + 1 : y + c.floorY;
            const ok = above
              ? !c.entrance && (!f.habitat || f.habitat === c.habitat) && c.height >= Math.max(t.sea, f.minY) &&
                c.height <= f.maxY &&
                (!world.portal || Math.max(Math.abs(wx - 8), Math.abs(wz - 8)) > 5) &&
                !nearby.some((p) => margin(p, wx, wz) <= 0)
              : y >= f.minY && y <= f.maxY && h <= c.height - 4 && (!t.undergroundDepth || y >= 4) && !cave(wx, h, wz, c);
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
      const intersects = shards.get(p.template)?.has(dx + "," + dz) ?? p.template.boxes.some((b) => {
        const { from: a, to: c } = rotate(b, p.turns);
        return (
          a[0] <= dx * 16 + 7 && c[0] >= dx * 16 - 8 && a[2] <= dz * 16 + 7 && c[2] >= dz * 16 - 8
        );
      });
      if (intersects)
        yield {
          kind: "structure",
          name: (p.template.external ? p.template.external.provider.split(":")[0] + ":" + world.id + "/" : "") + piece(p.template.name, p.turns, dx, dz),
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
      if (world.portal.surface)
        yield { kind: "fill", block: world.portal.surface, from: [8, y + 1, 8], to: [9, y + 3, 8] };
    }
  }
  return { column, sites, plan, noise, cave };
}
