import type { Template, WorldDefinition } from "../../sdk/worldgen.mts";
import { footprint, seedKey } from "../../sdk/worldgen/terrain.mts";
export function dimensionNumber(namespace: string, w: WorldDefinition) {
  return w.terrain.neteaseId ?? 22 + ((seedKey(namespace + ":" + w.id) >>> 0) % 2147483626);
}
export function validateWorlds(namespace: string, worlds: readonly WorldDefinition[],
  libraries: readonly ReturnType<typeof import("../../sdk/worldgen.mts").defineLandmarks>[] = []) {
  const ids = new Set<string>(),
    numbers = new Set<number>(),
    commands = new Set<string>(),
    gates = new Set<string>();
  const check = (ok: unknown, label: string) => {
    if (!ok) throw Error("Invalid world generation: " + label);
  };
  const name = (id: string) =>
    check(typeof id === "string" && /^[a-z][a-z0-9_]{0,47}$/.test(id), "identifier " + id);
  const resource = (id: unknown) =>
    check(typeof id === "string" && /^[a-z0-9_]+:[a-z0-9_]+$/.test(id), "resource " + id);
  const range = (n: number, min: number, max: number) => Number.isFinite(n) && n >= min && n <= max;
  const int = (n: number, min: number, max: number) => Number.isInteger(n) && range(n, min, max);
  function validateTemplate(v: Template, native: boolean) {
    for (const part of v.assets ?? []) {
      check(/^[a-z0-9_]+(?:\/[a-z0-9_]+)*$/.test(part.path) && part.at.length === 3 && part.size.length === 3 &&
        part.size.every((n, i) => int(n, 1, i === 1 ? 256 : 64) &&
          int(part.at[i], i === 1 ? 1 - n : -256, 256 - n)), "asset bounds " + part.path);
    }
    for (const b of v.boxes) {
      resource(b.block);
      check(
        b.from.length === 3 &&
          b.to.length === 3 &&
          b.from.every(
            (a, i) => int(a, i === 1 ? 0 : native ? -256 : -63, b.to[i]) && int(b.to[i], a, native ? 255 : i === 1 ? 127 : 63),
          ),
        "bounds " + v.name,
      );
    }
  }
  const published = new Set<string>();
  for (const { dimension, templates } of libraries) {
    name(dimension);
    for (const v of templates) {
      name(v.name);
      const key = dimension + "/" + v.name;
      check(v.assets?.length && !v.external && !published.has(key), "published landmark " + key);
      published.add(key);
      validateTemplate(v, true);
    }
  }
  for (const w of worlds) {
    name(w.id);
    check(!ids.has(w.id), "duplicate dimension " + w.id);
    ids.add(w.id);
    const t = w.terrain,
      num = dimensionNumber(namespace, w);
    check(int(num, 22, 2147483647) && !numbers.has(num), "NetEase dimension " + num);
    numbers.add(num);
    check(
      t.kind === "terrain" &&
        int(t.sea, 10, 140) &&
        range(t.scale, 0.1, 32) &&
        range(t.relief, 0, 4) &&
        range(t.warp, 0, 128) &&
        range(t.caves, 0, 0.4),
      "terrain " + w.id,
    );
    check(int(t.radius, 1, 12) && int(t.writesPerTick, 1, 128), "budget " + w.id);
    if (t.seed !== undefined)
      check(typeof t.seed === "string" && /^[ -~]{1,80}$/.test(t.seed), "seed");
    if (t.floor !== undefined) resource(t.floor);
    if (t.undergroundDepth !== undefined)
      check(!!t.floor && int(t.undergroundDepth, 8, 252), "underground depth " + w.id);
    if (t.caverns !== undefined) check(range(t.caverns, 0, 0.4) && t.caves > 0, "caverns");
    resource(t.rock);
    resource(t.liquid);
    resource(t.defaultBiome);
    const biomes = new Set<string>(),
      templates = new Map<string, string>(),
      structures = new Set<string>();
    check(w.biomes.length, "missing biomes " + w.id);
    for (const b of w.biomes) {
      name(b.id);
      check(!biomes.has(b.id), "duplicate biome " + b.id);
      biomes.add(b.id);
      resource(b.soil);
      resource(b.surface);
      for (const v of [b.beach, b.cliff, b.ice, ...(b.patches ?? [])]) if (v !== undefined) resource(v);
      check(
        [b.temperature, b.moisture, b.elevation].every((v) => range(v, -10, 10)),
        "climate " + b.id,
      );
    }
    const centers = new Map<string, { x: number; z: number }>();
    if (t.regions) {
      const { size, centers: points, searchRadius = 0 } = t.regions;
      check(int(size, 16, 4096) && size % 16 === 0 && points.length, "region size " + w.id);
      check(int(searchRadius, 0, size / 2) && searchRadius % 16 === 0, "region search radius " + w.id);
      for (const pt of points) {
        check(biomes.has(pt.biome) && !centers.has(pt.biome) && [pt.x, pt.z].every(v =>
          int(v, -size / 2, size / 2 - 1) && (v & 15) === 8) && range(pt.uplift, -64, 64), "region " + pt.biome);
        if (pt.landform !== undefined) {
          check(["alpine", "mesa", "karst", "caldera", "dunes", "terraces", "crags", "basin"].includes(pt.landform),
            "landform " + pt.biome);
        }
        centers.set(pt.biome, pt);
      }
      for (const [paths, ridge] of [[t.regions.ridges, true], [t.regions.rivers, false]] as const) {
        for (const path of paths ?? []) {
          check(path.length >= 2, "landform path " + w.id);
          for (const [i, point] of path.entries()) {
            const [x, z, radius, rise] = point;
            check(point.length === (ridge ? 4 : 3) && [x, z].every(v => range(v, -size / 2, size / 2)) &&
              range(radius, 1, size / 2) && (!ridge || range(rise!, 0, 180)), "landform point " + w.id);
            if (i) {
              const [a, b] = path[i - 1];
              check((x - a) % size !== 0 || (z - b) % size !== 0, "zero-length landform segment " + w.id);
            }
          }
        }
      }
    }
    const pads: { x: number; z: number; r: number }[] = w.portal ? [{ x: 8, z: 8, r: 14 }] : [];
    let randomSites = false;
    const habitats = ["bank", "shelter", "open", "slope", "ridge"];
    for (const f of w.features) {
      if (f.habitat !== undefined) check(f.kind === "scatter" && habitats.includes(f.habitat), "habitat " + f.block);
      resource(f.block);
      check(
        int(f.attempts, 1, 128) &&
          int(f.size, 1, 64) &&
          int(f.minY, 0, 180) &&
          int(f.maxY, f.minY, f.kind === "scatter" ? 252 : 180) &&
          f.biomes.every((b) => biomes.has(b)),
        "distribution " + f.block,
      );
    }
    for (const s of [...w.structures, ...w.groves]) {
      name(s.id);
      check(!structures.has(s.id), "duplicate structure " + s.id);
      structures.add(s.id);
      check(
        s.variants.length &&
          range(s.chance, 0, 1) &&
          (s.kind === "grove" ? int(s.attempts, 1, 32) : int(s.blend, 1, 64)) &&
          range(s.maxSlope, 0, 180) &&
          s.biomes.every((v) => biomes.has(v)),
        "structure " + s.id,
      );
      if (s.habitat !== undefined)
        check((s.kind === "grove" ? !!s.form : !s.region) && habitats.includes(s.habitat), "habitat " + s.id);
      if (s.kind === "grove" && s.form !== undefined)
        check(["tree", "rock", "ground"].includes(s.form), "grove form " + s.id);
      if (s.kind === "landmark") {
        if (s.depth !== undefined) check(int(s.depth, 0, t.sea), "depth " + s.id);
        if (s.maxSurfaceY !== undefined)
          check(s.region && int(s.maxSurfaceY, t.sea + 4, 180), "maximum foundation height " + s.id);
        if (s.waterDepth !== undefined)
          check(int(s.waterDepth, 1, t.sea - 4) && !s.startingSite && s.maxSurfaceY === undefined &&
            s.waterDepth + (s.depth ?? 0) < t.sea, "water depth " + s.id);
        if (s.region !== undefined) {
          const center = centers.get(s.region);
          if (!center || randomSites || s.startingSite || s.biomes.length || s.chance !== 1)
            throw Error("Invalid regional landmark: " + s.id);
          const r = Math.max(...s.variants.map(footprint)) + s.blend + (t.regions?.searchRadius ?? 0);
          check(2 * r < s.spacing, "regional landmark outside cell " + s.id);
          const gap = (a: number, b: number) => Math.min(Math.abs(a - b), s.spacing - Math.abs(a - b));
          for (const p of pads)
            check(Math.max(gap(p.x, center.x), gap(p.z, center.z)) > r + p.r, "overlapping landmark " + s.id);
          pads.push({ ...center, r });
        } else randomSites = true;
        if (s.startingSite) {
          const edge = Math.ceil((Math.max(...s.variants.map(footprint)) + s.blend + 1) / 16);
          check(
            s === w.structures[0] && s.spacing / 16 >= 2 * edge + 2,
            "starting site must be first and fit its region",
          );
        }
        check((s.residents?.length ?? 0) <= 16, "resident count");
        const radius = Math.max(7, ...s.variants.map(footprint));
        for (const p of s.residents ?? []) {
          resource(p.typeId);
          check(
            p.at.length === 3 && p.at.every((n, i) => (i === 1 ? int(n, 0, 126) : int(n, -radius, radius))),
            "resident position",
          );
        }
      }
      for (const v of s.variants) {
        name(v.name);
        const geometry = JSON.stringify([s.kind, v.boxes, v.assets, v.external]);
        check(
          (v.external || v.boxes.length || v.assets?.length) && (!templates.has(v.name) || templates.get(v.name) === geometry),
          "empty or conflicting template " + v.name,
        );
        templates.set(v.name, geometry);
        const native = !!v.external || !!v.assets?.length;
        if (native) {
          if (s.kind !== "landmark" || !s.region) throw Error("Native templates require a regional landmark: " + v.name);
          if (v.external) {
            resource(v.external.provider);
            check(s.variants.length === 1 && !v.assets && !v.boxes.length, "mixed external template " + v.name);
          }
          const top = Math.max(v.external?.to[1] ?? 0, ...(v.assets ?? []).map(a => a.at[1] + a.size[1] - 1), ...v.boxes.map(b => b.to[1]));
          check((s.maxSurfaceY ?? 180) + 1 - (s.depth ?? 0) + top <= 319, "landmark exceeds build height " + s.id);
        }
        validateTemplate(v, native);
        if (s.kind === "grove") check(footprint(v) <= 7, "grove template too wide " + v.name);
        else
          check(
            int(s.spacing, 16, 4096) &&
              s.spacing % 16 === 0 &&
              s.spacing / 16 > 2 * Math.ceil((footprint(v) + s.blend + 1) / 16),
            "spacing too small or unaligned " + s.id,
          );
      }
    }
    if (w.portal) {
      const { frame, key, cooldown, command, surface } = w.portal;
      if (surface !== undefined) {
        resource(surface);
        check(surface !== frame && surface !== "minecraft:air", "portal surface " + w.id);
      }
      if (command !== undefined) {
        resource(command);
        check(
          !command.startsWith("minecraft:") && !commands.has(command),
          "portal command " + command,
        );
        commands.add(command);
      }
      resource(frame);
      resource(key);
      check(
        frame !== "minecraft:air" && int(cooldown, 1, 12000) && !gates.has(frame + "/" + key),
        "ambiguous or invalid portal " + w.id,
      );
      gates.add(frame + "/" + key);
    }
  }
}
