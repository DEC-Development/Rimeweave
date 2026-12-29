import { join } from "node:path";
import { loadItemGeometry, modelMotion } from "../../../compiler/models/item-geometry.mts";
import type { ItemPlan } from "../../../../sdk/content-plan.mts";
import type { Config } from "../../../project/types.mts";
import type { ContentDefinitions } from "../../../compiler/content.mts";

import type { Files } from "../../../build/artifacts.mts";
import { bedrockVersion } from "../version.mts";
import {
  ammunitionIds,
  ammunitionIdentifier,
  chargeTicks,
  maxUseTicks,
  projectileDamageStages,
  projectileProfile,
} from "../../../compiler/items/projectiles.mts";

/** Shared native projectile entities and billboard rendering for both Bedrock editions. */
export function bedrockProjectileEntities(
  c: Config,
  content: ContentDefinitions,
  files: Files,
  netease = false,
) {
  const bp = netease ? "behavior_pack" : c.id + "_BP",
    rp = netease ? "resource_pack" : c.id + "_RP";
  const plans = content.projectiles ?? [];
  if (!plans.length) return;
  const json = (path: string, value: object) => {
    files[path] = JSON.stringify(value, null, 2);
  };
  const controller = "controller.render." + c.id + "_projectile",
    animation = "animation." + c.id + ".projectile_billboard";
  json(`${rp}/render_controllers/${c.id}_projectiles.json`, {
    format_version: "1.10.0",
    render_controllers: {
      [controller]: {
        geometry: "Geometry.default",
        materials: [{ "*": "Material.default" }],
        textures: ["Texture.default"],
      },
    },
  });
  json(`${rp}/animations/${c.id}_projectiles.animation.json`, {
    format_version: "1.10.0",
    animations: {
      [animation]: {
        loop: true,
        bones: {
          body: {
            rotation: [
              "query.camera_rotation(0)",
              "query.camera_rotation(1) - query.body_y_rotation",
              0,
            ],
          },
        },
      },
    },
  });
  const flights = new Map<string,string>();
  const clips: Record<string,object> = {};
  const wake = "animation." + c.id + ".projectile_trail";
  for (const definition of plans) {
    const p = projectileProfile(definition),
      identifier = c.id + ":" + p.id;
    const lifetime = (p.lifetimeTicks ?? 1200) / 20;
    const explosion = (profile: NonNullable<typeof p.impactExplosion>) => ({
      "minecraft:explode": {
        fuse_lit: true, fuse_length: 0, power: profile.power,
        causes_fire: profile.fire ?? false, breaks_blocks: profile.breaksBlocks ?? true,
        destroy_affected_by_griefing: profile.mobGriefing ?? false,
      },
    });
    const projectile = (damage: number) => ({
      power: p.speed,
      inertia: p.inertia,
      liquid_inertia: p.liquidInertia,
      gravity: p.gravity,
      uncertainty_base: 0,
      uncertainty_multiplier: 0,
      ...(p.igniteTicks ? { catch_fire: true, on_fire_time: p.igniteTicks / 20 } : {}),
      on_hit: {
        ...(p.hitEffect ? { mob_effect: {
          effect: p.hitEffect.id.replace(/^minecraft:/, ""),
          durationeasy: p.hitEffect.duration[0],
          durationnormal: p.hitEffect.duration[1],
          durationhard: p.hitEffect.duration[2],
          amplifier: p.hitEffect.amplifier,
        } } : {}),
        impact_damage: {
          damage: p.damageMax === undefined ? damage : [damage, p.damageMax],
          knockback: true,
          semi_random_diff_damage: false,
          destroy_on_hit: false,
          ...(p.igniteTicks ? { catch_fire: true } : {}),
        },
        ...(p.impactExplosion
          ? { definition_event: { event_trigger: { event: "rw_impact", target: "self" }, affect_projectile: true } }
          : { remove_on_hit: {} }),
      },
    });
    const timer = (seconds: number, event: string) => ({
      looping: false,
      time: seconds,
      time_down_event: { event, target: "self" },
    });
    const groups: Record<string, object> = { rw_expired: { "minecraft:instant_despawn": {} } };
    const events: Record<string, object> = {
      rw_expire: { add: { component_groups: ["rw_expired"] } },
    };
    if (p.expiryExplosion) groups.rw_expired = explosion(p.expiryExplosion);
    if (p.impactExplosion) {
      groups.rw_impact = explosion(p.impactExplosion);
      events.rw_impact = { add: { component_groups: ["rw_impact"] } };
    }
    if (p.damageGrowth) {
      const damages = projectileDamageStages(p),
        interval = (p.damageGrowth.intervalTicks ?? 1) / 20;
      for (const [index, damage] of damages.entries()) {
        const group = "rw_flight_" + index,
          final = index === damages.length - 1;
        groups[group] = {
          "minecraft:projectile": projectile(damage),
          "minecraft:timer": timer(
            final ? lifetime - index * interval : interval,
            final ? "rw_expire" : "rw_grow_" + (index + 1),
          ),
        };
        events[index === 0 ? "minecraft:entity_spawned" : "rw_grow_" + index] = {
          ...(index ? { remove: { component_groups: ["rw_flight_" + (index - 1)] } } : {}),
          add: { component_groups: [group] },
        };
      }
    }
    json(`${bp}/entities/${p.id}.json`, {
      format_version: netease ? "1.16.0" : "1.21.50",
      "minecraft:entity": {
        description: {
          identifier,
          is_spawnable: false,
          is_summonable: true,
          is_experimental: false,
        },
        components: {
          "minecraft:collision_box": { width: 0.25, height: 0.25 },
          "minecraft:physics": {},
          "minecraft:projectile": projectile(p.damage),
          "minecraft:timer": timer(lifetime, "rw_expire"),
        },
        events,
        component_groups: groups,
      },
    });
    const model = !netease && p.model;
    const trail = !netease && p.trailParticle;
    const animations: Record<string,string> = {};
    let geometry = "geometry.item_sprite";
    if (model) {
      const mesh = loadItemGeometry(c,model);
      geometry = mesh.description.identifier;
      if (!flights.has(geometry)) {
        const motion = modelMotion(join(c.root,"assets",model.geometry.slice(0,-".geo.json".length)),mesh.bones.map(b=>b.name));
        if (motion?.tracks) {
          const name = "animation." + c.id + ".projectile_flight_" + flights.size;
          flights.set(geometry,name);
          clips[name] = {
            loop: true, animation_length: motion.duration,
            bones: Object.fromEntries([...motion.tracks].map(([bone,frames]) => [bone, {rotation:Object.fromEntries(frames)}])),
          };
        }
      }
      const flight = flights.get(geometry);
      if (flight) animations.flight = flight;
    } else animations.billboard = animation;
    if (trail) {
      animations.trail = wake;
      clips[wake] = {loop:true,animation_length:0.05,particle_effects:{"0.02":{effect:"trail"}}};
    }
    const animate = Object.keys(animations);
    const omitEmpty = !netease && bedrockVersion(c) === "1.26.71" && !animate.length;
    json(`${rp}/entity/${p.id}.entity.json`, {
      format_version: "1.10.0",
      "minecraft:client_entity": {
        description: {
          identifier,
          materials: { default: "entity_alphatest" },
          textures: { default: p.texture.replace(/\.png$/, "") },
          geometry: { default: geometry },
          ...(trail ? {particle_effects: {trail}} : {}),
          render_controllers: [controller],
          ...(!omitEmpty && { animations }),
          scripts: { ...(!omitEmpty && { animate }), ...(model ? {scale:model.scale} : {}) },
        },
      },
    });
  }
  if (Object.keys(clips).length) json(`${rp}/animations/${c.id}_flight.animation.json`,{format_version:"1.10.0",animations:clips});
}

export function bedrockRangedComponents(
  c: Config,
  item: ItemPlan,
  components: Record<string, unknown>,
) {
  if (item.projectile)
    components["minecraft:projectile"] = { projectile_entity: c.id + ":" + item.projectile };
  const ticks = chargeTicks(item);
  if (item.ranged) {
    components["minecraft:shooter"] = {
      ammunition: ammunitionIds(item).map((id) => ({
        item: ammunitionIdentifier(c.id, id),
        use_offhand: true,
        search_inventory: true,
        use_in_creative: true,
      })),
      max_draw_duration: ticks / 20,
      scale_power_by_draw_duration: item.ranged.kind === "bow",
      charge_on_draw: item.ranged.kind === "crossbow",
    };
    components["minecraft:enchantable"] = {
      slot: item.ranged.kind,
      value: item.ranged.enchantability ?? 1,
    };
    const tags = (components["minecraft:tags"] as { tags: string[] } | undefined)?.tags ?? [];
    components["minecraft:tags"] = { tags: [...new Set([...tags, item.ranged.kind])] };
  }
  if (item.throwable)
    components["minecraft:throwable"] = {
      do_swing_animation: true,
      ...(ticks
        ? {
            min_draw_duration: 0.05,
            max_draw_duration: ticks / 20,
            scale_power_by_draw_duration: true,
          }
        : {}),
    };
  if (ticks) {
    components["minecraft:use_modifiers"] = {
      use_duration: maxUseTicks / 20,
      movement_modifier: 0.2,
    };
    components["minecraft:use_animation"] = item.ranged?.kind === "crossbow" ? "crossbow" : "bow";
  }
}

export function bedrockProjectilePlans(c: Config, content: ContentDefinitions) {
  return {
    projectiles: (content.projectiles ?? []).map((p) => c.id + ":" + p.id),
    charged: content.items
      .filter((i) => chargeTicks(i) > 0)
      .map((i) => [c.id + ":" + i.id, chargeTicks(i)]),
  };
}

/** Uses native Script API notifications; no collision polling or simulated hit tests. */
export const bedrockProjectileRuntime = `
function installProjectileEvents(world,system,plans,notify){
  const charged=new Map(plans.charged),projectiles=new Set(plans.projectiles),charging=new Map();
  const snapshot=entity=>({id:entity.id,typeId:entity.typeId});
  const location=(dimension,position)=>({dimensionId:dimension.id,x:position.x,y:position.y,z:position.z});
  const projectileEvent=(projectile,source,dimension,position)=>({projectile:snapshot(projectile),...(source?{source:snapshot(source)}:{}),location:location(dimension,position)});
  const chargeEvent=(source,stack,ticks,charge)=>({player:{id:source.id,name:source.name},item:toolItemSnapshot(stack),chargedTicks:ticks,charge});
  if(charged.size){
    world.afterEvents.itemStartUse.subscribe(e=>{
      const id=e.itemStack?.typeId;if(!charged.has(id))return;
      charging.set(e.source.id,{id,tick:system.currentTick});notify("item",id,"onChargeStart",chargeEvent(e.source,e.itemStack,0,0));
    });
    const release=e=>{
      const start=charging.get(e.source.id),id=e.itemStack?.typeId;
      if(!start||start.id!==id)return;
      charging.delete(e.source.id);const ticks=Math.max(0,system.currentTick-start.tick);
      notify("item",id,"onChargeRelease",chargeEvent(e.source,e.itemStack,ticks,Math.min(1,ticks/charged.get(id))));
    };
    world.afterEvents.itemReleaseUse.subscribe(release);
    world.afterEvents.itemCompleteUse.subscribe(release);
    world.afterEvents.itemStopUse.subscribe(e=>{const start=charging.get(e.source.id);system.run(()=>{if(charging.get(e.source.id)===start)charging.delete(e.source.id);});});
    world.afterEvents.playerLeave.subscribe(e=>charging.delete(e.playerId));
  }
  if(projectiles.size){
    world.afterEvents.entitySpawn.subscribe(e=>{
      const projectile=e.entity;if(!projectiles.has(projectile.typeId))return;
      const data=projectileEvent(projectile,projectile.getComponent("minecraft:projectile")?.owner,projectile.dimension,projectile.location);
      notify("projectile",projectile.typeId,"onLaunch",data);
    });
    world.afterEvents.projectileHitEntity.subscribe(e=>{
      const id=e.projectile.typeId;if(!projectiles.has(id))return;
      const target=e.getEntityHit().entity;
      notify("projectile",id,"onHitEntity",{...projectileEvent(e.projectile,e.source,e.dimension,e.location),target:snapshot(target)});
    });
    world.afterEvents.projectileHitBlock.subscribe(e=>{
      const id=e.projectile.typeId;if(!projectiles.has(id))return;
      const block=e.getBlockHit().block;
      notify("projectile",id,"onHitBlock",{...projectileEvent(e.projectile,e.source,e.dimension,e.location),block:{typeId:block.typeId,...location(block.dimension,block.location)}});
    });
  }
}
`;
