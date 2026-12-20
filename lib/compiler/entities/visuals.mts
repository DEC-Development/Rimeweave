import ts from "typescript";
import { modelGeometries } from "../models/geometry-format.mts";
import { prepareVisualEntity } from "./legacy-client.mts";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { EntityPlan } from "../../../sdk/entity-plan.mts";
import type {
  AnimationEffect,
  AnimationPose,
  AnimationPredicate,
  EntityMaterial,
  EntityRenderLayer,
  ModelLocator,
  VisualVector,
} from "../../../sdk/entity-visuals.mts";
import type { Config } from "../../project/types.mts";
import { projectAssets } from "../../project/assets.mts";
import { actionProperty } from "../../../sdk/entity-action-runtime.mts";
import { nativeStateId } from "../../../sdk/entity-runtime.mts";
import { motionAssets, clipIdentifier } from "./motion.mts";
import { visualCondition, visualNumber } from "./visual-condition.mts";

export type FaceName = "north" | "south" | "east" | "west" | "up" | "down";
export type FaceUv = {
  uv: readonly [number, number];
  uv_size?: readonly [number, number];
  material_instance?: string;
};
export type ModelCube = {
  origin: VisualVector;
  size: VisualVector;
  uv: readonly [number, number] | Partial<Record<FaceName, FaceUv>>;
  inflate?: number;
  mirror?: boolean;
  pivot?: VisualVector;
  rotation?: VisualVector;
};
export type ModelBone = {
  name: string;
  parent?: string;
  pivot?: VisualVector;
  rotation?: VisualVector;
  mirror?: boolean;
  cubes?: ModelCube[];
  locators?: Record<
    string,
    | VisualVector
    | { offset: VisualVector; rotation?: VisualVector; ignore_inherited_scale?: boolean }
  >;
};
export type ModelGeometry = {
  description: {
    identifier: string;
    texture_width: number;
    texture_height: number;
    [key: string]: unknown;
  };
  bones: ModelBone[];
};
export type AnimationAsset = {
  animation_length?: number;
  loop?: boolean | string;
  bones?: Record<string, Record<string, unknown>>;
  motionCues?: readonly {tick:number;effect:AnimationEffect}[];
  timeline?: unknown;
  particle_effects?: unknown;
  sound_effects?: unknown;
  [key: string]: unknown;
};
export type VisualTransition = { to: string; when?: AnimationPredicate; behavior?: string; channel?: string };
export type VisualState = AnimationPose & { transitions: readonly VisualTransition[] };
export type VisualController = {
  name: string;
  initial: string;
  states: Record<string, VisualState>;
  behavior?: boolean;
  channel?: string;
  nested?: boolean;
};

export const zero: VisualVector = [0, 0, 0];
export const vector = (value: unknown, length: number): value is number[] =>
  Array.isArray(value) && value.length === length && value.every(Number.isFinite);
export function readVisualJson(directory: string): unknown[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? readVisualJson(join(directory, entry.name))
      : entry.name.endsWith(".json")
        ? [readModelJson(join(directory, entry.name))]
        : [],
  );
}
function readModelJson(path: string): unknown {
  const result=ts.parseConfigFileTextToJson(path,readFileSync(path,"utf8"));
  if(result.error)throw Error("Invalid visual asset: "+path);
  return result.config;
}
const identifier = (value: string) => /^[a-z][a-z0-9_]*$/.test(value);
const texturePath = (value: string) =>
  /^textures\/[a-z0-9_./-]+$/.test(value) && !value.split("/").includes("..");
const fileTexture = (value: string) => (value.endsWith(".png") ? value : value + ".png");
export function hasTypedVisuals(entity: EntityPlan) {
  return !!(
    entity.client?.properties?.length ||
    entity.client?.importFrom ||
    entity.client?.clips ||
    entity.client?.parameters ||
    entity.client?.effects ||
    entity.client?.controller ||
    entity.client?.controllers ||
    entity.client?.locators ||
    entity.client?.render ||
    Object.values(entity.stateMachine?.states ?? {}).some((state) => state.animation) ||
    Object.values(entity.parallelActions ?? {}).some(action => action.state.animation)
  );
}

export function getVisualControllers(entity: EntityPlan): VisualController[] {
  const result: VisualController[] = [];
  const definitions = { ...(entity.client?.controller ? { visual: entity.client.controller } : {}), ...entity.client?.controllers };
  for (const [name, authored] of Object.entries(definitions)) {
    if (!identifier(name) || name === "behavior" || name.startsWith("action_") ||
      (name === "visual" && entity.client?.controller && entity.client.controllers?.visual))
      throw Error("Reserved or invalid visual controller name: " + name);
    if (Object.hasOwn(entity.client?.clips ?? {}, name) || Object.hasOwn(entity.client?.animations ?? {}, name))
      throw Error("Conflicting animation and controller name: " + name);
    if (!Object.hasOwn(authored.states, authored.initial))
      throw Error("Invalid initial animation state: " + entity.id);
    const states = Object.fromEntries(
      Object.entries(authored.states).map(([name, state]) => {
        if (!identifier(name)) throw Error("Invalid animation state: " + name);
        for (const t of state.transitions ?? [])
          if (!Object.hasOwn(authored.states, t.to) || typeof t.when !== "function")
            throw Error("Invalid animation transition: " + name + " -> " + t.to);
        return [name, { ...state, transitions: state.transitions ?? [] }];
      }),
    );
    result.push({ name, initial: authored.initial, states });
  }
  const machine = entity.stateMachine;
  if (machine && Object.values(machine.states).some((state) => state.animation)) {
    const names = Object.keys(machine.states);
    const stateName = (name: string) => "behavior_" + name;
    const routes: VisualTransition[] = names.map((name) => ({
      to: stateName(name),
      behavior: name,
    }));
    const states: Record<string, VisualState> = { entry: { transitions: routes } };
    for (const name of names) {
      const pose = machine.states[name].animation;
      states[stateName(name)] = {
        ...pose,
        cues: pose?.cues?.flatMap((cue) =>
          cue.effect ? [{ tick: cue.tick, effect: cue.effect }] : [],
        ),
        transitions: routes.filter((t) => t.behavior !== name),
      };
    }
    result.push({ name: "behavior", initial: "entry", states, behavior: true });
  }
  const parallel = Object.entries(entity.parallelActions ?? {});
  for (const channel of new Set(parallel.map(([,action])=>action.channel))) {
    const actions = parallel.filter(([,action])=>action.channel===channel);
    if (!actions.some(([,action]) => action.state.animation)) continue;
    const routes: VisualTransition[] = [
      { to: "idle", behavior: "idle", channel },
      ...actions.map(([name]) => ({ to: name, behavior: name, channel })),
    ];
    const states: Record<string, VisualState> = {
      idle: { transitions: routes.filter(route=>route.to!=="idle") },
    };
    for (const [name, action] of actions) {
      states[name] = {
        ...action.state.animation,
        cues: action.state.animation?.cues?.flatMap(cue => cue.effect ? [{tick:cue.tick,effect:cue.effect}] : []),
        transitions: routes.filter(route=>route.to!==name),
      };
    }
    result.push({ name: "action_" + channel, initial: "idle", states, channel });
  }
  const userControllers = new Map(result.filter(controller=>Object.hasOwn(definitions,controller.name)).map(controller=>[controller.name,controller]));
  const visited = new Set<string>(), active = new Set<string>();
  function visit(controller: VisualController) {
    if (active.has(controller.name)) throw Error("Recursive visual controller: " + controller.name);
    if (visited.has(controller.name)) return;
    active.add(controller.name);
    for (const state of Object.values(controller.states)) for (const play of state.play ?? []) {
      const child = userControllers.get(typeof play === "string" ? play : play.clip);
      if (child) { child.nested = true; visit(child); }
    }
    active.delete(controller.name);
    visited.add(controller.name);
  }
  result.forEach(visit);
  return result;
}

export function transitionCondition(
  t: VisualTransition,
  entity: EntityPlan,
  namespace: string,
  target: "java" | "bedrock",
) {
  if (t.behavior !== undefined && t.channel)
    return target === "java"
      ? `java.util.Objects.equals(actionState.apply(entity,${JSON.stringify(t.channel)}),${JSON.stringify(t.behavior)})`
      : `query.property('${namespace}:${actionProperty(t.channel)}') == ${nativeStateId(t.behavior)}`;
  if (t.behavior !== undefined)
    return target === "java"
      ? `java.util.Objects.equals(behaviorState,${JSON.stringify(t.behavior)})`
      : `query.property('${namespace}:state') == ${nativeStateId(t.behavior)}`;
  return visualCondition(t.when, entity, namespace, target);
}

export function material(value: EntityMaterial | undefined): Required<EntityMaterial> {
  const data = {
    blend: "cutout" as const,
    cull: false,
    emissive: false,
    depthWrite: value?.blend !== "additive" && value?.depthTest !== "always",
    depthTest: "lessEqual" as const,
    tint: [1, 1, 1, 1] as const,
    uv: { offset: [0, 0] as const, scale: [1, 1] as const },
    ...value,
  };
  if (
    !["opaque", "cutout", "translucent", "additive"].includes(data.blend) ||
    typeof data.cull !== "boolean" ||
    typeof data.emissive !== "boolean" ||
    typeof data.depthWrite !== "boolean" ||
    !["lessEqual", "always"].includes(data.depthTest) ||
    (data.depthTest === "always" && data.depthWrite) ||
    !Array.isArray(data.tint) ||
    data.tint.length !== 4 ||
    data.tint.some(
      (n) =>
        typeof n !== "function" && (typeof n !== "number" || !Number.isFinite(n) || n < 0 || n > 1),
    ) ||
    [data.uv.offset, data.uv.scale].some(
      (values) =>
        values !== undefined &&
        (!Array.isArray(values) ||
          values.length !== 2 ||
          values.some(
            (n) => typeof n !== "function" && (typeof n !== "number" || !Number.isFinite(n)),
          )),
    )
  )
    throw Error("Invalid entity render material");
  return data;
}
export function layers(entity: EntityPlan): readonly EntityRenderLayer[] {
  return entity.client?.render?.layers ?? [];
}

export function loadVisuals(c: Config, entity: EntityPlan) {
  entity=prepareVisualEntity(c,entity);
  const client = entity.client,
    assets = projectAssets(c);
  if (!client || !assets || assets.legacy)
    throw Error("Shared model assets required for entity: " + entity.id);
  const geometry = readVisualJson(join(assets.root, "models"))
    .flatMap(value=>modelGeometries(value) as ModelGeometry[])
    .find((value) => value.description?.identifier === client.geometry);
  if (!geometry?.bones?.length) throw Error("Missing model geometry: " + client.geometry);
  const bones = new Map(geometry.bones.map((bone) => [bone.name, bone]));
  if (bones.size !== geometry.bones.length) throw Error("Duplicate model bones: " + entity.id);
  const locators = new Map<string, Required<ModelLocator>>();
  for (const bone of geometry.bones) {
    const pivot = bone.pivot ?? zero;
    if (!vector(pivot, 3) || (bone.parent && !bones.has(bone.parent)))
      throw Error("Invalid bone: " + bone.name);
    for (const [name, value] of Object.entries(bone.locators ?? {})) {
      const data = Array.isArray(value)
        ? { offset: value, rotation: zero }
        : (value as {
            offset: VisualVector;
            rotation?: VisualVector;
            ignore_inherited_scale?: boolean;
          });
      if (locators.has(name) || !vector(data.offset, 3) || !vector(data.rotation ?? zero, 3))
        throw Error("Invalid model locator: " + name);
      if ("ignore_inherited_scale" in data && data.ignore_inherited_scale)
        throw Error(
          "Locator ignores inherited scale, which is not supported across editions: " + name,
        );
      locators.set(name, {
        bone: bone.name,
        offset: data.offset.map((n, i) => n - pivot[i]) as unknown as VisualVector,
        rotation: data.rotation ?? zero,
      });
    }
  }
  for (const [name, locator] of Object.entries(client.locators ?? {})) {
    if (
      !identifier(name) ||
      !bones.has(locator.bone) ||
      !vector(locator.offset ?? zero, 3) ||
      !vector(locator.rotation ?? zero, 3) ||
      locators.has(name)
    )
      throw Error("Invalid or duplicate entity locator: " + name);
    locators.set(name, {
      bone: locator.bone,
      offset: locator.offset ?? zero,
      rotation: locator.rotation ?? zero,
    });
  }
  const animations = Object.assign(
    {},
    ...readVisualJson(join(assets.root, "animations")).map(
      (value) => (value as { animations?: Record<string, AnimationAsset> }).animations ?? {},
    ),
  ) as Record<string, AnimationAsset>;
  const authored = motionAssets(c, entity, bones);
  for (const [id, asset] of Object.entries(authored)) {
    if (animations[id]) throw Error("Duplicate animation clip: " + id);
    animations[id] = asset;
  }
  const controllers = getVisualControllers(entity);
  const checkEffect = (effect: AnimationEffect) => {
    if (
      !effect ||
      typeof effect !== "object" ||
      ("particle" in effect
        ? !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(effect.particle)
        : !("sound" in effect) || !/^[a-z0-9_.:/-]+$/.test(effect.sound))
    )
      throw Error("Invalid state animation effect: " + entity.id);
    if (effect.locator && !locators.has(effect.locator))
      throw Error("Unknown animation locator: " + effect.locator);
  };
  for (const clip of Object.values(authored)) for (const cue of clip.motionCues ?? []) checkEffect(cue.effect);
  for (const effect of Object.values(client.effects ?? {})) checkEffect(effect);
  for (const controller of controllers)
    for (const [name, state] of Object.entries(controller.states)) {
      if (
        state.blendTicks !== undefined &&
        (!Number.isFinite(state.blendTicks) || state.blendTicks < 0)
      )
        throw Error("Invalid animation blend time: " + name);
      for (const value of state.play ?? []) {
        const playback = typeof value === "string" ? { clip: value } : value;
        const id = clipIdentifier(c, entity, playback.clip);
        if (!animations[id] && !controllers.some(candidate=>candidate.name===playback.clip&&candidate.nested))
          throw Error("Unknown animation clip or controller: " + playback.clip);
        if (
          playback.weight !== undefined &&
          typeof playback.weight !== "function" &&
          (!Number.isFinite(playback.weight) || playback.weight < 0 || playback.weight > 1)
        )
          throw Error("Invalid animation weight: " + playback.clip);
        visualCondition(playback.when, entity, c.id, "bedrock");
        if (playback.weight !== undefined)
          visualNumber(playback.weight, entity, c.id, "bedrock", true, true);
      }
      for (const t of state.transitions) transitionCondition(t, entity, c.id, "bedrock");
      for (const effect of state.effects ?? []) checkEffect(effect);
      for (const attachment of state.attachments ?? []) {
        checkEffect(attachment);
        if (
          !attachment.locator ||
          !locators.has(attachment.locator) ||
          (attachment.space !== undefined && !["world", "local"].includes(attachment.space))
        )
          throw Error("Invalid attached particle: " + name);
      }
      for (const cue of state.cues ?? []) {
        if (!Number.isInteger(cue.tick) || cue.tick < 0)
          throw Error("Invalid animation cue tick: " + name);
        checkEffect(cue.effect);
      }
    }
  if (client.render) {
    if (client.renderController || client.material)
      throw Error(
        "Use either typed rendering or imported native render controller/material: " + entity.id,
      );
    const validateMaterial = (value: EntityMaterial | undefined) => {
      const spec = material(value);
      for (const channel of spec.tint) visualNumber(channel, entity, c.id, "bedrock", false, true);
      for (const value of [...(spec.uv.offset ?? []), ...(spec.uv.scale ?? [])])
        visualNumber(value, entity, c.id, "bedrock", false);
    };
    validateMaterial(client.render.material);
    for (const [name, when] of Object.entries(client.render.visibility ?? {})) {
      if (!bones.has(name)) throw Error("Unknown visible bone: " + name);
      visualCondition(when, entity, c.id, "bedrock", false);
    }
    for (const layer of layers(entity)) {
      if (!texturePath(layer.texture) || !existsSync(join(assets.root, fileTexture(layer.texture))))
        throw Error("Missing entity layer texture: " + layer.texture);
      validateMaterial(layer.material);
      for (const name of layer.bones ?? [])
        if (!bones.has(name)) throw Error("Unknown render layer bone: " + name);
      visualCondition(layer.when, entity, c.id, "bedrock", false);
      for (const variant of layer.variants ?? []) {
        if (
          !texturePath(variant.texture) ||
          !existsSync(join(assets.root, fileTexture(variant.texture)))
        )
          throw Error("Missing entity variant texture: " + variant.texture);
        visualCondition(variant.when, entity, c.id, "bedrock", false);
      }
    }
  }
  return { geometry, bones, locators, animations, authored, controllers };
}
