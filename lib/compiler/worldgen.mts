import type { WorldDefinition } from "../../sdk/worldgen.mts";
import { footprint, seedKey } from "../../sdk/worldgen/terrain.mts";
export function dimensionNumber(namespace: string, w: WorldDefinition) {
  return w.terrain.neteaseId ?? 22 + ((seedKey(namespace + ":" + w.id) >>> 0) % 2147483626);
}
export function validateWorlds(namespace: string, worlds: readonly WorldDefinition[]) {
  const ids = new Set<string>(),
    numbers = new Set<number>(),
    commands = new Set<string>(),
    gates = new Set<string>();
  const check = (ok: unknown, label: string) => {
    if (!ok) throw Error("Invalid world generation: " + label);
  };
  const name = (id: string) =>
    check(typeof id === "string" && /^[a-z][a-z0-9_]{0,47}$/.test(id), "identifier " + id);
  const resource = (id: string) =>
    check(typeof id === "string" && /^[a-z0-9_]+:[a-z0-9_]+$/.test(id), "resource " + id);
  const range = (n: number, min: number, max: number) => Number.isFinite(n) && n >= min && n <= max;
  const int = (n: number, min: number, max: number) => Number.isInteger(n) && range(n, min, max);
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
      for (const v of [b.beach, b.cliff, b.ice]) if (v !== undefined) resource(v);
      check(
        [b.temperature, b.moisture, b.elevation].every((v) => range(v, -10, 10)),
        "climate " + b.id,
      );
    }
    for (const f of w.features) {
      resource(f.block);
      check(
        int(f.attempts, 1, 128) &&
          int(f.size, 1, 64) &&
          int(f.minY, 0, 180) &&
          int(f.maxY, f.minY, 180) &&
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
      if (s.kind === "landmark") {
        if (s.startingSite) {
          const edge = Math.ceil((Math.max(...s.variants.map(footprint)) + s.blend + 1) / 16);
          check(
            s === w.structures[0] && s.spacing / 16 >= 2 * edge + 2,
            "starting site must be first and fit its region",
          );
        }
        check((s.residents?.length ?? 0) <= 16, "resident count");
        for (const p of s.residents ?? []) {
          resource(p.typeId);
          check(
            p.at.length === 3 && p.at.every((n, i) => (i === 1 ? int(n, 0, 126) : int(n, -7, 7))),
            "resident position",
          );
        }
      }
      for (const v of s.variants) {
        name(v.name);
        const geometry = JSON.stringify([s.kind, v.boxes]);
        check(
          v.boxes.length && (!templates.has(v.name) || templates.get(v.name) === geometry),
          "empty or conflicting template " + v.name,
        );
        templates.set(v.name, geometry);
        for (const b of v.boxes) {
          resource(b.block);
          check(
            b.from.length === 3 &&
              b.to.length === 3 &&
              b.from.every(
                (a, i) => int(a, i === 1 ? 0 : -63, b.to[i]) && int(b.to[i], a, i === 1 ? 127 : 63),
              ),
            "bounds " + v.name,
          );
        }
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
      const { frame, key, cooldown, command } = w.portal;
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
