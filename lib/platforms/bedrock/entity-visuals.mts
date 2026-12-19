import type { Config } from "../../project/types.mts";
import type { Files } from "../../build/artifacts.mts";
import type { EntityDefinition } from "../../../sdk/entity.mts";
import type { AnimationEffect, EntityMaterial } from "../../../sdk/entity-visuals.mts";
import {
  hasTypedVisuals,
  loadVisuals,
  layers,
  material,
  transitionCondition,
  zero,
} from "../../compiler/entities/visuals.mts";
import { visualCondition, visualNumber } from "../../compiler/entities/visual-condition.mts";
import { attachedParticle } from "../../compiler/particles/attachments.mts";
import {
  serializeBedrockParticle,
  type ParticleDocument,
} from "../../compiler/particles/registry.mts";

/** Compile the entity's visual definition to the resource pack's native controllers. */
export function bedrockEntityVisuals(
  c: Config,
  entity: EntityDefinition,
  files: Files,
  prefix: string,
  particleDefinitions: ParticleDocument[] = [],
) {
  const client = entity.client!;
  if (!hasTypedVisuals(entity))
    return {
      materials: { default: client.material ?? "entity_alphatest" },
      textures: { default: client.texture },
      geometry: { default: client.geometry },
      ...(client.animations ? { animations: client.animations } : {}),
      ...(client.animate ? { scripts: { animate: client.animate } } : {}),
      render_controllers: [client.renderController ?? "controller.render.default"],
    };
  const plan = loadVisuals(c, entity),
    stem = `${c.id}.${entity.id}`;
  const animations: Record<string, string> = { ...client.animations },
    animate: (string | Record<string, string>)[] = [...(client.animate ?? [])];
  const particleEffects: Record<string, string> = {},
    soundEffects: Record<string, string> = {};
  const write = (path: string, value: unknown) => {
    const full = prefix + path;
    if (Object.hasOwn(files, full)) throw Error("Duplicate visual asset: " + full);
    files[full] = JSON.stringify(value, null, 2);
  };
  const alias = (id: string) => {
    if (Object.hasOwn(animations, id)) return id;
    const existing = Object.entries(animations).find(([, value]) => value === id)?.[0];
    if (existing) return existing;
    let name = `rw_clip_${Object.keys(animations).length}`;
    while (Object.hasOwn(animations, name)) name += "_";
    animations[name] = id;
    return name;
  };
  function effect(value: AnimationEffect) {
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
      ...(isParticle ? { bind_to_actor: false } : {}),
    };
  }
  let geometry = client.geometry;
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
              [key]: `${visualNumber(playback.weight ?? 1, entity, c.id, "bedrock", true, true)} * (${visualCondition(playback.when, entity, c.id, "bedrock")})`,
            };
      });
      if (state.cues?.length) {
        const cueId = `animation.${stem}.rw_${controller.name}_${name}_cues`;
        const timeParticles: Record<string, unknown[]> = {},
          timeSounds: Record<string, unknown[]> = {};
        for (const cue of state.cues) {
          const table = "particle" in cue.effect ? timeParticles : timeSounds;
          (table[String(cue.tick / 20)] ??= []).push(effect(cue.effect));
        }
        cueAnimations[cueId] = {
          loop: false,
          animation_length: Math.max(1, ...state.cues.map((cue) => cue.tick)) / 20,
          particle_effects: timeParticles,
          sound_effects: timeSounds,
        };
        play.push(alias(cueId));
      }
      const particles = (state.effects ?? []).filter((value) => "particle" in value).map(effect),
        sounds = (state.effects ?? []).filter((value) => "sound" in value).map(effect);
      for (const attachment of state.attachments ?? []) {
        const variant = attachedParticle(c, particleDefinitions, attachment);
        const path = prefix + `particles/rimeweave/${variant.id.replace(":", "/")}.particle.json`;
        const serialized = serializeBedrockParticle(variant);
        if (Object.hasOwn(files, path) && files[path] !== serialized)
          throw Error("Duplicate attached particle asset: " + path);
        files[path] = serialized;
        particles.push({
          ...effect({ particle: variant.id as `${string}:${string}`, locator: attachment.locator }),
          bind_to_actor: true,
        });
      }
      states[name] = {
        ...(play.length ? { animations: play } : {}),
        ...(state.blendTicks ? { blend_transition: state.blendTicks / 20 } : {}),
        ...(state.transitions.length
          ? {
              transitions: state.transitions.map((t) => ({
                [t.to]: transitionCondition(t, entity, c.id, "bedrock"),
              })),
            }
          : {}),
        ...(particles.length ? { particle_effects: particles } : {}),
        ...(sounds.length ? { sound_effects: sounds } : {}),
      };
    }
    const id = `controller.animation.${stem}.rw_${controller.name}`;
    controllers[id] = { initial_state: controller.initial, states };
    animate.push(alias(id));
  }
  if (Object.keys(controllers).length)
    write(`animation_controllers/rw_${entity.id}.json`, {
      format_version: "1.10.0",
      animation_controllers: controllers,
    });
  if (Object.keys(cueAnimations).length)
    write(`animations/rw_${entity.id}_cues.json`, {
      format_version: "1.8.0",
      animations: cueAnimations,
    });
  const renderControllers: (string | Record<string, string>)[] = [],
    materials: Record<string, string> = { default: client.material ?? "entity_alphatest" },
    textures: Record<string, string> = { default: client.texture };
  if (client.render) {
    const definitions: Record<string, unknown> = {},
      materialDefs: Record<string, unknown> = { version: "1.0.0" };
    function render(
      index: number,
      texture: string,
      value: EntityMaterial | undefined,
      mask: readonly string[] | undefined,
      when?: import("../../../sdk/entity-visuals.mts").AnimationPredicate,
      variants?: import("../../../sdk/entity-visuals.mts").EntityRenderLayer["variants"],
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
      const addStates = [
          ...(spec.cull ? [] : ["DisableCulling"]),
          ...(spec.depthWrite ? [] : ["DisableDepthWrite"]),
        ],
        removeStates = [
          ...(spec.cull ? ["DisableCulling"] : []),
          ...(spec.depthWrite ? ["DisableDepthWrite"] : []),
        ];
      materialDefs[`${name}:${parent}`] = {
        ...(addStates.length ? { "+states": addStates } : {}),
        ...(removeStates.length ? { "-states": removeStates } : {}),
        "+defines": ["COLOR_BASED", ...(value?.uv ? ["USE_UV_ANIM"] : [])],
        ...(spec.blend === "additive" ? { blendSrc: "SourceAlpha", blendDst: "One" } : {}),
      };
      materials[key] = name;
      textures[key] = texture.replace(/\.png$/, "");
      const selected = new Set(mask ?? plan.bones.keys());
      const visibility = Array.from(plan.bones.keys(), (bone) => ({
        [bone]: selected.has(bone)
          ? visualCondition(client.render!.visibility?.[bone], entity, c.id, "bedrock", false)
          : "0.0",
      }));
      const id = `controller.render.${stem}.rw_${key}`;
      let textureExpression = `Texture.${key}`;
      for (const [i, variant] of Array.from((variants ?? []).entries()).reverse()) {
        const alias = `${key}_variant_${i}`;
        textures[alias] = variant.texture.replace(/\.png$/, "");
        textureExpression = `(${visualCondition(variant.when, entity, c.id, "bedrock", false)}) ? Texture.${alias} : (${textureExpression})`;
      }
      const channel = (i: number) =>
        visualNumber(spec.tint[i], entity, c.id, "bedrock", false, true);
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
                  visualNumber(n, entity, c.id, "bedrock", false),
                ),
                scale: (spec.uv.scale ?? [1, 1]).map((n) =>
                  visualNumber(n, entity, c.id, "bedrock", false),
                ),
              },
            }
          : {}),
      };
      renderControllers.push(
        when ? { [id]: visualCondition(when, entity, c.id, "bedrock", false) } : id,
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
    write(`materials/rw_${entity.id}.material`, { materials: materialDefs });
  } else renderControllers.push(client.renderController ?? "controller.render.default");
  return {
    materials,
    textures,
    geometry: { default: geometry },
    ...(Object.keys(animations).length ? { animations } : {}),
    ...(animate.length ? { scripts: { animate } } : {}),
    ...(Object.keys(particleEffects).length ? { particle_effects: particleEffects } : {}),
    ...(Object.keys(soundEffects).length ? { sound_effects: soundEffects } : {}),
    render_controllers: renderControllers,
  };
}
