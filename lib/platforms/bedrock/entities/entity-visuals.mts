import { prepareVisualEntity, legacyBindings } from "../../../compiler/entities/legacy-client.mts";
import type { Config } from "../../../project/types.mts";
import type { Files } from "../../../build/artifacts.mts";
import type { EntityPlan } from "../../../../sdk/entity-plan.mts";
import type { AnimationEffect, EntityMaterial } from "../../../../sdk/entity-visuals.mts";
import {
  hasTypedVisuals,
  loadVisuals,
  layers,
  material,
  transitionCondition,
  zero,
} from "../../../compiler/entities/visuals.mts";
import * as molang from "./property-layout.mts";
import { bedrockEntityLayer } from "./entity-layers.mts";
import { bedrockMotionAssets } from "../motion.mts";
import { clipIdentifier } from "../../../compiler/entities/motion.mts";
import { visualCondition, visualNumber } from "../../../compiler/entities/visual-condition.mts";
import { attachedParticle } from "../../../compiler/particles/attachments.mts";
import {
  serializeBedrockParticle,
  type ParticleDocument,
} from "../../../compiler/particles/registry.mts";

/** Compile the entity's visual definition to the resource pack's native controllers. */
export function bedrockEntityVisuals(
  c: Config,
  entity: EntityPlan,
  files: Files,
  prefix: string,
  particleDefinitions: ParticleDocument[] = [],
) {
  entity = prepareVisualEntity(c, entity);
  const layer = bedrockEntityLayer(entity);
  const native = entity.appearance?.animation === "native" ? layer : undefined;
  const scale = entity.appearance?.scale;
  if (scale !== undefined && (!Number.isFinite(scale) || scale <= 0))
    throw Error("Invalid model scale: " + entity.id);
  if (!entity.client) {
    const texture = entity.appearance?.texture?.replace(/^[a-z0-9_.-]+:/, "").replace(/\.png$/, "");
    if (!layer || !texture?.startsWith("textures/")) throw Error("Missing model texture: " + entity.id);
    entity = { ...entity, client: { geometry: layer.geometry, texture } };
  }
  const client = entity.client!;
  const imports = legacyBindings(entity);
  const animations: Record<string, string> = { ...native?.animations, ...client.animations },
    animate = [...(client.animate ?? [])];
  // Preserve authored weights even when the same animation is bound under another alias.
  const playbackName = (entry: string | Record<string, string>) =>
    typeof entry === "string" ? entry : Object.keys(entry)[0];
  const playing = new Set(animate.map(entry => animations[playbackName(entry)]));
  function playOnce(entry: string | Record<string, string>) {
    const id = animations[playbackName(entry)];
    if (playing.has(id)) return;
    playing.add(id);
    animate.push(entry);
  }
  if (native) {
    for (const entry of native.animate) {
      const name = playbackName(entry);
      if (animations[name] === native.animations[name]) playOnce(entry);
    }
  }
  const preAnimation = [
    ...(native?.preAnimation ?? []).filter(line => !imports?.preAnimation.includes(line)),
    ...(imports?.preAnimation ?? []),
  ];
  const initialize = imports?.initialize ?? [];
  const particleEffects: Record<string, string> = { ...native?.particleEffects },
    soundEffects: Record<string, string> = {};
  const renderControllers: (string | Record<string, string>)[] = [],
    textures: Record<string, string> = { default: client.texture };
  let geometry = client.geometry;
  const layerRender = client.render || client.renderController || imports?.renderControllers.length ? undefined : layer;
  const materials: Record<string, string> = layerRender ? { ...layerRender.materials } : { default: "entity_alphatest" };
  if (client.material) materials.default = client.material;
  if (!client.render) {
    if (imports?.renderControllers.length) {
      Object.assign(textures, imports.textures, { default: client.texture });
      renderControllers.push(...imports.renderControllers);
    } else renderControllers.push(client.renderController ?? layerRender?.renderController ?? "controller.render.default");
  }
  function description() {
    const scripts = {
      ...(scale !== undefined ? { scale: String(scale) } : {}),
      ...(animate.length ? { animate } : {}),
      ...(preAnimation.length ? { pre_animation: preAnimation } : {}),
      ...(initialize.length ? { initialize } : {}),
    };
    return {
      materials,
      textures,
      geometry: { default: geometry },
      ...(Object.keys(animations).length ? { animations } : {}),
      ...(Object.keys(scripts).length ? { scripts } : {}),
      ...(Object.keys(particleEffects).length ? { particle_effects: particleEffects } : {}),
      ...(Object.keys(soundEffects).length ? { sound_effects: soundEffects } : {}),
      render_controllers: renderControllers,
    };
  }
  if (!hasTypedVisuals(entity)) return description();
  const plan = loadVisuals(c, entity),
    stem = `${c.id}.${entity.id}`;
  const write = (path: string, value: unknown) => {
    const full = prefix + path;
    if (Object.hasOwn(files, full)) throw Error("Duplicate visual asset: " + full);
    files[full] = JSON.stringify(value, null, 2);
  };
  const alias = (clipName: string) => {
    const controller = plan.controllers.find(candidate=>candidate.name===clipName && candidate.nested);
    const id = controller ? `controller.animation.${stem}.rw_${controller.name}` : clipIdentifier(c, entity, clipName);
    if (Object.hasOwn(animations, id)) return id;
    const existing = Object.entries(animations).find(([, value]) => value === id)?.[0];
    if (existing) return existing;
    let name = `rw_clip_${Object.keys(animations).length}`;
    while (Object.hasOwn(animations, name)) name += "_";
    animations[name] = id;
    return name;
  };
  function effectReference(value: AnimationEffect) {
    const isParticle = "particle" in value,
      id = isParticle ? value.particle : value.sound,
      table = isParticle ? particleEffects : soundEffects;
    let name = Object.entries(table).find(([, entry]) => entry === id)?.[0];
    if (!name) {
      name = `rw_effect_${Object.keys(table).length}`;
      table[name] = id;
    }
    return {
      effect: name,
      ...(value.locator ? { locator: value.locator } : {}),
    };
  }
  function oneShot(value: AnimationEffect) {
    const reference = effectReference(value);
    return "particle" in value ? { ...reference, bind_to_actor: false } : reference;
  }
  if (Object.keys(client.locators ?? {}).length) {
    geometry = `geometry.${stem}.rw`;
    const model = structuredClone(plan.geometry);
    model.description.identifier = geometry;
    for (const [name, locator] of Object.entries(client.locators ?? {})) {
      const bone = model.bones.find((bone) => bone.name === locator.bone)!;
      const offset = (locator.offset ?? zero).map((n, i) => n + (bone.pivot ?? zero)[i]);
      (bone.locators ??= {})[name] = {
        offset: offset as unknown as typeof zero,
        rotation: locator.rotation ?? zero,
      };
    }
    write(`models/entity/rw_${entity.id}.geo.json`, {
      format_version: "1.12.0",
      "minecraft:geometry": [model],
    });
  }
  const controllers: Record<string, unknown> = {},
    cueAnimations: Record<string, unknown> = {};
  for (const controller of plan.controllers) {
    const states: Record<string, unknown> = {};
    for (const [name, state] of Object.entries(controller.states)) {
      const play: (string | Record<string, string>)[] = (state.play ?? []).map((value) => {
        const playback = typeof value === "string" ? { clip: value } : value,
          key = alias(playback.clip);
        return playback.weight === undefined && !playback.when
          ? key
          : {
              [key]: `${visualNumber(playback.weight ?? 1, entity, c.id, molang, true, true)} * (${visualCondition(playback.when, entity, c.id, molang)})`,
            };
      });
      if (state.cues?.length) {
        const cueId = `animation.${stem}.rw_${controller.name}_${name}_cues`;
        const timeParticles: Record<string, unknown[]> = {},
          timeSounds: Record<string, unknown[]> = {};
        for (const cue of state.cues) {
          const table = "particle" in cue.effect ? timeParticles : timeSounds;
          (table[String(cue.tick / 20)] ??= []).push(oneShot(cue.effect));
        }
        cueAnimations[cueId] = {
          loop: false,
          animation_length: Math.max(1, ...state.cues.map((cue) => cue.tick)) / 20,
          particle_effects: timeParticles,
          sound_effects: timeSounds,
        };
        play.push(alias(cueId));
      }
      const particles = (state.effects ?? []).filter((value) => "particle" in value).map(oneShot),
        sounds = (state.effects ?? []).filter((value) => "sound" in value).map(oneShot);
      for (const attachment of state.attachments ?? []) {
        const variant = attachedParticle(c, particleDefinitions, attachment);
        const path = prefix + `particles/rimeweave/${variant.id.replace(":", "/")}.particle.json`;
        const serialized = serializeBedrockParticle(variant);
        if (Object.hasOwn(files, path) && files[path] !== serialized)
          throw Error("Duplicate attached particle asset: " + path);
        files[path] = serialized;
        // Controllers bind by default. Bedrock 26.32 rejects an explicit true.
        particles.push(effectReference({
          particle: variant.id as `${string}:${string}`,
          locator: attachment.locator,
        }));
      }
      states[name] = {
        ...(play.length ? { animations: play } : {}),
        ...(state.blendTicks ? { blend_transition: state.blendTicks / 20 } : {}),
        ...(state.transitions.length
          ? {
              transitions: state.transitions.map((t) => ({
                [t.to]: transitionCondition(t, entity, c.id, molang),
              })),
            }
          : {}),
        ...(particles.length ? { particle_effects: particles } : {}),
        ...(sounds.length ? { sound_effects: sounds } : {}),
      };
    }
    const id = `controller.animation.${stem}.rw_${controller.name}`;
    controllers[id] = { initial_state: controller.initial, states };
    if (!controller.nested) playOnce(alias(id));
  }
  if (Object.keys(controllers).length)
    write(`animation_controllers/rw_${entity.id}.json`, {
      format_version: "1.10.0",
      animation_controllers: controllers,
    });
  for (const [name, value] of Object.entries(client.effects ?? {})) {
    if ("particle" in value) particleEffects[name] = value.particle;
    else soundEffects[name] = value.sound;
  }
  const authoredAnimations = Object.fromEntries(Object.entries(plan.authored).map(([id,clip])=>{
    const {motionCues,...asset}=clip;
    const particle_effects:Record<string,unknown[]>={},sound_effects:Record<string,unknown[]>={};
    for(const cue of motionCues??[]) {
      const table="particle" in cue.effect?particle_effects:sound_effects;
      (table[String(cue.tick/20)]??=[]).push(oneShot(cue.effect));
    }
    return [id,{...asset,...(Object.keys(particle_effects).length?{particle_effects}:{}),...(Object.keys(sound_effects).length?{sound_effects}:{})}];
  }));
  const trailUpdates: string[] = [];
  if (Object.keys(plan.authored).length)
    write(`animations/rw_${entity.id}_motion.json`, {
      format_version: "1.8.0",
      animations: bedrockMotionAssets(c, entity, authoredAnimations, trailUpdates),
    });
  if (Object.keys(cueAnimations).length)
    write(`animations/rw_${entity.id}_cues.json`, {
      format_version: "1.8.0",
      animations: cueAnimations,
    });
  if (client.render) {
    const definitions: Record<string, unknown> = {},
      materialDefs: Record<string, unknown> = { version: "1.0.0" };
    function render(
      index: number,
      texture: string,
      value: EntityMaterial | undefined,
      mask: readonly string[] | undefined,
      when?: import("../../../../sdk/entity-visuals.mts").AnimationPredicate,
      variants?: import("../../../../sdk/entity-visuals.mts").EntityRenderLayer["variants"],
    ) {
      const spec = material(value),
        key = index === 0 ? "default" : `layer_${index}`,
        name = `${c.id}_${entity.id}_rw_${key}`;
      const parent =
        spec.blend === "opaque"
          ? "entity"
          : spec.blend === "translucent" || spec.blend === "additive"
            ? "entity_alphablend"
            : "entity_alphatest";
      // Plain cutout and glow layers can use stock material names. Keep their
      // aliases valid even on clients that do not load custom material files.
      const stock = !value?.uv && spec.depthTest === "lessEqual" && !spec.cull
        ? spec.blend === "cutout" && spec.depthWrite && !value?.tint
          ? "entity_alphatest"
          : spec.blend === "additive" && spec.emissive && !spec.depthWrite
            ? "entity_beam_additive"
            : undefined
        : undefined;
      const addStates = [
          ...(spec.cull ? [] : ["DisableCulling"]),
          ...(spec.depthWrite ? [] : ["DisableDepthWrite"]),
          ...(spec.depthTest === "always" ? ["DisableDepthTest"] : []),
        ],
        removeStates = [
          ...(spec.cull ? ["DisableCulling"] : []),
          ...(spec.depthWrite ? ["DisableDepthWrite"] : []),
        ];
      if (!stock) materialDefs[`${name}:${parent}`] = {
        ...(addStates.length ? { "+states": addStates } : {}),
        ...(removeStates.length ? { "-states": removeStates } : {}),
        "+defines": ["COLOR_BASED", ...(value?.uv ? ["USE_UV_ANIM"] : [])],
        ...(spec.blend === "additive" ? { blendSrc: "SourceAlpha", blendDst: "One" } : {}),
      };
      materials[key] = stock ?? name;
      textures[key] = texture.replace(/\.png$/, "");
      const selected = new Set(mask ?? plan.bones.keys());
      const visibility = Array.from(plan.bones.keys(), (bone) => ({
        [bone]: selected.has(bone)
          ? visualCondition(client.render!.visibility?.[bone], entity, c.id, molang, false)
          : "0.0",
      }));
      const id = `controller.render.${stem}.rw_${key}`;
      let textureExpression = `Texture.${key}`;
      for (const [i, variant] of Array.from((variants ?? []).entries()).reverse()) {
        const alias = `${key}_variant_${i}`;
        textures[alias] = variant.texture.replace(/\.png$/, "");
        textureExpression = `(${visualCondition(variant.when, entity, c.id, molang, false)}) ? Texture.${alias} : (${textureExpression})`;
      }
      const channel = (i: number) =>
        visualNumber(spec.tint[i], entity, c.id, molang, false, true);
      definitions[id] = {
        geometry: "Geometry.default",
        materials: [{ "*": `Material.${key}` }],
        textures: [textureExpression],
        part_visibility: visibility,
        ignore_lighting: spec.emissive,
        color: {
          r: channel(0),
          g: channel(1),
          b: channel(2),
          a: channel(3),
        },
        ...(value?.uv
          ? {
              uv_anim: {
                offset: (spec.uv.offset ?? [0, 0]).map((n) =>
                  visualNumber(n, entity, c.id, molang, false),
                ),
                scale: (spec.uv.scale ?? [1, 1]).map((n) =>
                  visualNumber(n, entity, c.id, molang, false),
                ),
              },
            }
          : {}),
      };
      renderControllers.push(
        when ? { [id]: visualCondition(when, entity, c.id, molang, false) } : id,
      );
    }
    render(0, client.texture, client.render.material, undefined);
    layers(entity).forEach((layer, index) =>
      render(index + 1, layer.texture, layer.material, layer.bones, layer.when, layer.variants),
    );
    write(`render_controllers/rw_${entity.id}.json`, {
      format_version: "1.8.0",
      render_controllers: definitions,
    });
    // Bedrock resolves the entity material table at a fixed path. All entities
    // in this resource pack share that table, including custom render layers.
    if (Object.keys(materialDefs).length > 1) {
      const path = prefix + "materials/entity.material";
      const existing = files[path];
      const table = existing === undefined ? { materials: {} }
        : JSON.parse(typeof existing === "string" ? existing : new TextDecoder().decode(existing));
      for (const [key, definition] of Object.entries(materialDefs)) {
        if (key !== "version" && Object.hasOwn(table.materials, key))
          throw Error("Duplicate entity material: " + key);
        table.materials[key] = definition;
      }
      files[path] = JSON.stringify(table, null, 2);
    }
  }
  const parameters = Object.entries(client.parameters ?? {}).map(([name,value]) => {
    if (!/^[a-z][a-z0-9_]*$/.test(name)) throw Error("Invalid animation parameter: " + name);
    return `variable.${name}=${visualNumber(value,entity,c.id, molang,false)};`;
  });
  preAnimation.push(...parameters, ...trailUpdates);
  return description();
}
