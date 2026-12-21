import { readdirSync, readFileSync, realpathSync, existsSync } from "node:fs";
import { join, relative, isAbsolute } from "node:path";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import type { Config } from "../project/types.mts";
import { projectAssets } from "../project/assets.mts";
import { frameworkRoot } from "../project/paths.mts";
import { readWorldMap } from "../../simulator/index.mts";
import type { parseDesign } from "../project/design.mts";
import type { Program } from "../../sdk/index.mts";
import type { WikiNotes } from "../../sdk/wiki.mts";
import type { Declarations } from "../compiler/declarations.mts";
import { planCreative, defaultItemSection } from "../compiler/creative.mts";
import { loadEntities } from "../compiler/entities/registry.mts";
import {
  loadVisuals,
  layers,
  type AnimationAsset,
  type ModelGeometry,
} from "../compiler/entities/visuals.mts";
import { keyframes } from "../compiler/entities/keyframes.mts";
import { clockSampler } from "../compiler/entities/visual-condition.mts";
import { modelGeometries } from "../compiler/models/geometry-format.mts";
import { loadParticleDefinitions } from "../compiler/particles/registry.mts";
import { label, type Catalog, type Clip, type Entry } from "./catalog.mts";

function bake(id: string, asset: AnimationAsset): Clip {
  const clip: Clip = {
    id,
    duration: asset.animation_length ?? 0,
    loop: asset.loop === true,
    tracks: [],
    partial: false,
  };
  for (const [bone, channels] of Object.entries(asset.bones ?? {}))
    for (const [channel, value] of Object.entries(channels)) {
      if (!["position", "rotation", "scale"].includes(channel)) continue;
      const frames = keyframes(value, id, channel);
      if (!frames.length) continue;
      clip.duration = Math.max(clip.duration, frames.at(-1)!.time);
      const dynamic = frames.some((f) => [...f.pre, ...f.post].some((v) => typeof v !== "number"));
      if (!dynamic) {
        clip.tracks.push({
          bone,
          channel,
          keys: frames.map((f) => ({ ...f, pre: f.pre.map(Number), post: f.post.map(Number) })),
        });
        continue;
      }
      // Sample the compiler's clock-only expression subset. Never evaluate arbitrary project JS.
      if (frames.length !== 1 || clip.duration > 300) {
        clip.partial = true;
        continue;
      }
      const sample = frames[0].post.map((v) => {
        try {
          if (typeof v !== "string") return clockSampler(v);
        } catch {
          /* viewer-dependent track */
        }
        clip.partial = true;
        return () => (channel === "scale" ? 1 : 0);
      });
      const keys = Array.from({ length: Math.ceil((clip.duration || 2) * 20) + 1 }, (_, i) => {
        const time = i / 20;
        const point = sample.map((fn) => fn(time));
        if (!point.every(Number.isFinite)) throw Error("Non-finite animation value: " + id);
        return { time, mode: 0, pre: point, post: point };
      });
      clip.tracks.push({ bone, channel, keys });
    }
  clip.duration ||= 2;
  return clip;
}

export async function catalog(c: Config, d: Declarations, rules?: Program): Promise<Catalog> {
  const entries: Entry[] = [];
  const textures: Record<string, string> = Object.create(null);
  const assets = projectAssets(c);
  function file(path: string) {
    if (
      !assets ||
      !path ||
      !/^(textures|models)\/[a-zA-Z0-9_./-]+$/.test(path) ||
      path.split("/").includes("..")
    )
      throw Error("Invalid Wiki asset: " + path);
    const root = realpathSync(assets.root);
    const target = realpathSync(join(root, path));
    const rel = relative(root, target);
    if (rel.startsWith("..") || isAbsolute(rel)) throw Error("Wiki asset outside project: " + path);
    return readFileSync(target);
  }
  function texture(path?: string) {
    if (!path) return;
    if (!textures[path])
      textures[path] =
        "data:image/png;base64," +
        file(path.endsWith(".png") ? path : path + ".png").toString("base64");
    return path;
  }
  // Bundle a self-contained tileset. Projects may replace individual faces.
  const tiles = join(frameworkRoot, "lib/wiki/tiles");
  for (const filename of readdirSync(tiles)) {
    if (!filename.endsWith(".png")) continue;
    const path = "textures/blocks/" + filename;
    if (assets && existsSync(join(assets.root, path))) texture(path);
    else
      textures[path] =
        "data:image/png;base64," + readFileSync(join(tiles, filename)).toString("base64");
  }
  function add(kind: string, data: object, index = 0) {
    const details = data as Record<string, unknown>;
    const info = (details.wiki ?? {}) as WikiNotes;
    if (
      typeof info !== "object" ||
      [info.title, info.intent, info.notes, info.animation].some(
        (n) => n !== undefined && typeof n !== "string",
      ) ||
      (info.steps !== undefined &&
        (!Array.isArray(info.steps) || info.steps.some((s) => typeof s !== "string")))
    )
      throw Error("Invalid wiki metadata on " + details.id);
    const id = String(details.id ?? kind + "_" + (index + 1));
    const title = String(
      info.title ??
        details.displayName ??
        details.name ??
        details.title ??
        id.split(":").at(-1)!.replaceAll("_", " "),
    );
    const entry: Entry = { kind, id, title, details, info, clips: [] };
    entries.push(entry);
    return entry;
  }
  for (const entity of await loadEntities(c, d.entities)) {
    const e = add("entities", entity);
    if (!e.info.title && entity.bossBar) e.title = entity.bossBar.name;
    e.health = entity.health;
    e.movement = entity.movement;
    e.range = entity.followRange;
    e.power = entity.attackDamage;
    e.flying = entity.navigation === "fly" || entity.gravity === false;
    e.goals = entity.behaviors?.map((b) => b.kind);
    e.states = entity.stateMachine;
    e.events = entity.events;
    e.triggers = entity.triggers;
    if (entity.client && !assets?.legacy) {
      const { geometry, animations } = loadVisuals(c, entity);
      e.model = geometry;
      e.texture = texture(entity.client.texture);
      e.layers = layers(entity).flatMap((l) => (l.texture ? [texture(l.texture)!] : []));
      e.clips = Object.entries(animations)
        .filter(([, a]) =>
          Object.keys(a.bones ?? {}).some((name) => geometry.bones.some((b) => b.name === name)),
        )
        .map(([id, a]) => bake(id, a));
    }
  }
  const creative = planCreative(d);
  const order = creative.rows.flatMap((r) => r.members.map((m) => m.id));
  for (const kind of ["items", "blocks", "projectiles"] as const) {
    for (const value of d[kind]) {
      const e = add(kind, value);
      if ("texture" in value && typeof value.texture === "string")
        e.texture = texture(value.texture);
      if ("inventoryIcon" in value) e.icon = texture(value.inventoryIcon);
      if ("model" in value && value.model) {
        const path = value.model.geometry;
        const geometry = modelGeometries(
          JSON.parse(
            file(path)
              .toString("utf8")
              .replace(/^\uFEFF/, ""),
          ),
        )[0] as ModelGeometry;
        if (!geometry?.bones) throw Error("Missing Wiki geometry: " + path);
        e.model = geometry;
        e.icon ??= e.texture;
        if ("texture" in value.model && typeof value.model.texture === "string")
          e.texture = texture(value.model.texture);
      }
      if ("weapon" in value) e.power = value.weapon?.attackDamage;
      const row = creative.byId.get(value.id);
      if (kind !== "projectiles" && (!("creative" in value) || value.creative !== false)) {
        e.tab =
          row?.tab?.title ??
          label(
            row?.section ??
              (kind === "blocks"
                ? "building"
                : defaultItemSection(value as Declarations["items"][number])),
          );
        e.group = row?.group?.title ?? row?.vanilla;
        e.order = row ? order.indexOf(value.id) : order.length;
      }
    }
  }
  d.particles.forEach((p) => {
    const e = add("particles", { ...p, wiki: p.definition.wiki });
    if (assets && existsSync(join(assets.root, p.definition.texture + ".png")))
      e.texture = texture(p.definition.texture);
  });
  if (c.particles)
    for (const p of await loadParticleDefinitions(c, d.particles)) {
      if (!d.particles.some((item) => item.id === p.id)) add("particles", p);
    }
  for (const kind of [
    "recipes",
    "lootTables",
    "huds",
    "playerAnimations",
    "dimensions",
    "attributes",
    "effects",
    "enchantments",
    "damageTypes",
  ] as const)
    (d[kind] ?? []).forEach((v, i) => add(kind, v, i));
  rules?.rules.forEach((r, i) =>
    add(
      "rules",
      {
        ...r,
        title:
          r.event === "first"
            ? "首次进入世界"
            : r.event === "interval"
              ? "每 " + r.ticks + " 刻"
              : "对方块使用 " + r.item,
      },
      i,
    ),
  );
  if (c.entry.includes(join(".rimeweave", "design")) && existsSync(c.entry + ".map.json")) {
    const { statements } = JSON.parse(readFileSync(c.entry + ".map.json", "utf8")) as ReturnType<
      typeof parseDesign
    >;
    const groups = new Map<string, string[]>();
    for (const s of statements) {
      const key = s.file + " · " + s.section;
      const group = groups.get(key) ?? [];
      group.push(s.text);
      groups.set(key, group);
    }
    for (const [id, lines] of groups)
      add("design", { id, title: id.split(" · ").at(-1), wiki: { intent: lines.join("\n") } });
  }
  if (!entries.length)
    add("project", { id: c.id, title: c.name, mode: c.mode ?? "rules", targets: c.targets });
  let world: Catalog["world"];
  const source = assets && join(assets.root, "wiki", "world.json");
  if (source && existsSync(source)) {
    const value = JSON.parse(readFileSync(source, "utf8").replace(/^\uFEFF/, ""));
    world = readWorldMap(value);
  }
  return {
    name: c.name,
    version: c.version,
    id: c.id,
    targets: c.targets,
    entries,
    textures,
    rules,
    world,
  };
}

export async function compileWiki(c: Config, d: Declarations, rules?: Program) {
  const data = await catalog(c, d, rules);
  const base = join(frameworkRoot, "lib/wiki");
  const { outputFiles } = await build({
    entryPoints: [join(base, "app.mts")],
    bundle: true,
    write: false,
    platform: "browser",
    format: "iife",
    target: "es2022",
    minify: true,
    legalComments: "inline",
  });
  const json = JSON.stringify(data, (_key, v) =>
    typeof v === "function" ? "[脚本回调]" : v,
  ).replaceAll("<", "\\u003c");
  const script = outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
  const css = readFileSync(join(base, "style.css"), "utf8");
  const license = readFileSync(
    fileURLToPath(new URL("../LICENSE", import.meta.resolve("three"))),
    "utf8",
  );
  return (
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'"><title>Rimeweave Wiki</title><style>' +
    css +
    "</style></head><body><!-- Includes SimplePixel tiles by StarNinjas (CC0). https://github.com/starninjas/SimplePixel\nThree.js\n" +
    license +
    '\n--><script type="application/json" id="catalog">' +
    json +
    "</script><script>" +
    script +
    "</script></body></html>"
  );
}
