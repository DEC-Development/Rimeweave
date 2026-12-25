import ts from "typescript";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Config } from "../../project/types.mts";
import type { EntityPlan } from "../../../sdk/entity-plan.mts";
import type { AnimationEffect } from "../../../sdk/entity-visuals.mts";
import { projectAssets } from "../../project/assets.mts";

interface LegacyBindings {
  textures: Record<string,string>;
  renderControllers: string[];
  initialize: string[];
  preAnimation: string[];
  variables: Map<string, string>;
}
const imported = new WeakMap<EntityPlan, LegacyBindings>();

export function legacyBindings(entity: EntityPlan) {
  return imported.get(entity);
}

/** Import the author-owned client entity metadata while keeping gameplay decisions in TS. */
export function prepareVisualEntity(c: Config, entity: EntityPlan): EntityPlan {
  const client = entity.client;
  if (!client?.importFrom || imported.has(entity)) return entity;
  const source = client.importFrom;
  if (!/^imports\/[a-zA-Z0-9_./-]+\.json$/.test(source) || source.split("/").includes(".."))
    throw Error("Invalid imported client entity path: " + source);
  const root = projectAssets(c);
  if (!root || root.legacy) throw Error("Shared assets are required for imported client entities");
  const path = join(root.root, source);
  const parsed = ts.parseConfigFileTextToJson(path, readFileSync(path, "utf8"));
  if (parsed.error) throw Error("Invalid imported client entity: " + source);
  const description = parsed.config?.["minecraft:client_entity"]?.description;
  if (!description) throw Error("Missing imported client entity description: " + source);
  const effects: Record<string, AnimationEffect> = {};
  for (const [name, id] of Object.entries(description.particle_effects ?? {})) {
    if (typeof id !== "string" || !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id))
      throw Error("Invalid imported particle alias: " + name);
    effects[name] = { particle: id as `${string}:${string}` };
  }
  for (const [name, id] of Object.entries(description.sound_effects ?? {})) {
    if (typeof id !== "string") throw Error("Invalid imported sound alias: " + name);
    effects[name] = { sound: id };
  }
  const initialize = (description.scripts?.initialize ?? []) as string[];
  const preAnimation = (description.scripts?.pre_animation ?? []) as string[];
  if (
    !Array.isArray(initialize) ||
    !Array.isArray(preAnimation) ||
    [...initialize, ...preAnimation].some((value) => typeof value !== "string")
  )
    throw Error("Invalid imported animation scripts: " + source);
  const variables = new Map<string, string>();
  for (const statement of [...initialize, ...preAnimation].flatMap((value) => value.split(";"))) {
    const match = /^\s*(?:v|variable)\.([a-z_][a-z0-9_]*)\s*=\s*(.+?)\s*$/i.exec(statement);
    if (match) variables.set(match[1].toLowerCase(), match[2]);
  }
  const prepared = {
    ...entity,
    client: {
      ...client,
      animations: { ...description.animations, ...client.animations },
      effects: { ...effects, ...client.effects },
    },
  };
  // Native multi-pass controllers need their texture aliases alongside the model.
  const textures: Record<string,string> = {};
  const renderControllers: string[] = [];
  if (!client.render && !client.renderController && description.render_controllers?.length) {
    for (const [key, path] of Object.entries(description.textures ?? {})) {
      if (!/^[a-z0-9_]+$/.test(key) || typeof path !== "string" || !/^textures\/[a-z0-9_./-]+$/.test(path) || path.includes(".."))
        throw Error("Invalid imported texture: " + key);
      textures[key] = path;
    }
    for (const id of description.render_controllers) {
      if (typeof id !== "string" || !/^controller\.render\.[a-z0-9_.-]+$/.test(id))
        throw Error("Invalid imported render controller: " + id);
      renderControllers.push(id);
    }
  }
  imported.set(prepared, { initialize, preAnimation, variables, textures, renderControllers });
  return prepared;
}
