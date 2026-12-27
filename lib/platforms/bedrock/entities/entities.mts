import { propertyLayout } from "./property-layout.mts";
import { projectAssets } from "../../../project/assets.mts";
import { createBedrockAI } from "./entity-ai.mts";
import type { EntityPlan } from "../../../../sdk/entity-plan.mts";
import type { Config } from "../../../project/types.mts";
import type { Files } from "../../../build/artifacts.mts";
import { bedrockResistanceTriggers } from "./entity-damage.mts";
import { effectiveStates } from "../../../compiler/entities/validate.mts";
import { actionProperty, actionStartEvent, actionStopEvent } from "../../../../sdk/entity-action-runtime.mts";
import { nativeStateId } from "../../../../sdk/entity-runtime.mts";
import { bedrockEntityLayer } from "./entity-layers.mts";
import {bedrockEntityVisuals} from "./entity-visuals.mts";
import {bedrockEntityTimeline} from "./entity-timeline.mts";
import type {ParticleDocument} from "../../../compiler/particles/registry.mts";

// Bedrock validates the JSON token type even for integral float defaults and bounds.
function floatLiteral(value: number) {
  const token = String(value);
  if (!/^-?\d+$/.test(token)) return value;
  return (JSON as JSON & { rawJSON(text: string): unknown }).rawJSON(token + ".0");
}

/** Emit entity behavior definitions. A resource-pack client entity is supplied separately. */
export function bedrockEntities(
  c: Config,
  defs: EntityPlan[],
  files: Files,
  target: "bedrock" | "netease",
  particleDefinitions:ParticleDocument[] = [],
) {
  for (const d of defs) {
    if (target === "netease" && (d.stateMachine || d.events || d.triggers))
      throw Error("NetEase entity state machines and triggers are not implemented");
    const components: Record<string, unknown> = {
      "minecraft:health": { value: d.health, max: d.health },
      "minecraft:collision_box": { width: d.size.width, height: d.size.height },
      "minecraft:physics": { has_gravity: d.gravity ?? true, has_collision: true },
    };
    if (d.knockbackResistance !== undefined)
      components["minecraft:knockback_resistance"] = { value: floatLiteral(d.knockbackResistance) };
    if (d.bossBar) components["minecraft:boss"] = {
      name: d.bossBar.name,
      hud_range: d.bossBar.range ?? 32,
      should_darken_sky: d.bossBar.darkenSky ?? false,
    };
    if (d.fuse) {
      const { explosion, ticks } = d.fuse;
      components["minecraft:explode"] = {
        fuse_lit: true, fuse_length: ticks / 20, power: explosion.power,
        causes_fire: explosion.fire ?? false, breaks_blocks: explosion.breaksBlocks ?? true,
        destroy_affected_by_griefing: explosion.mobGriefing ?? false,
      };
    }
    if (d.equipment) components["minecraft:equipment"] = {
      table: "loot_tables/rimeweave/" + d.equipment.table.id + ".json",
      slot_drop_chance: Object.entries(d.equipment.drops).map(([slot, drop_chance]) => ({
        slot: slot === "mainhand" || slot === "offhand" ? "slot.weapon." + slot : "slot.armor." + slot,
        drop_chance,
      })),
    };
    if(d.loot)components["minecraft:loot"]={table:"loot_tables/entities/"+d.id+".json"};
    if(d.rideable){components["minecraft:rideable"]={seat_count:1,family_types:["player"],interact_text:"action.interact.mount",seats:[{position:d.rideable.seat??[0,d.size.height*0.8,0]}]};if(d.rideable.control!==false)components["minecraft:input_ground_controlled"]={};}
    if (d.movement !== undefined || d.stateMachine) {
      components["minecraft:movement"] = { value: d.movement };
      const navigation=d.navigation??"walk";
      if(navigation==="fly") {components["minecraft:can_fly"]={};components["minecraft:movement.fly"]={};components["minecraft:navigation.fly"]={can_path_from_air:true,can_path_over_water:true};}
      else if(navigation==="swim"){components["minecraft:movement.sway"]={};components["minecraft:navigation.swim"]={can_swim:true,can_walk:false};components["minecraft:breathable"]={breathes_water:true,breathes_air:false,total_supply:15};}
      else{components["minecraft:movement.basic"]={};components["minecraft:navigation.walk"]={can_path_over_water:true,avoid_water:navigation!=="amphibious",can_swim:navigation==="amphibious",...([...d.behaviors??[],...Object.values(d.stateMachine?.states??{}).flatMap(state=>state.behaviors??[])].some(goal=>goal.kind==="openDoor")?{can_open_doors:true,can_pass_doors:true}:{})};}
    }
    if(d.canClimb)components["minecraft:can_climb"]={};
    components["minecraft:type_family"] = { family: [c.id + "_" + d.id, "mob"] };
    components["minecraft:follow_range"] = { value: d.followRange ?? 16 };
    if (d.attackDamage) components["minecraft:attack"] = { damage: d.attackDamage };
    if (d.movement !== undefined || d.stateMachine) components["minecraft:jump.static"] = {};

    const damageTriggers: unknown[] = bedrockResistanceTriggers(d,c.id);

    if (d.triggers?.interact)
      components["minecraft:interact"] = {
        interactions: [
          {
            on_interact: { event: c.id + ":" + d.triggers.interact, target: "self" },
            interact_text: "action.interact.use",
          },
        ],
      };
    const groups: Record<string, Record<string, unknown>> = {};
    const events: Record<string, unknown> = {};
    if (d.transform) {
      const event = c.id + ":rw_transform";
      const { on, into, delayTicks = 0 } = d.transform;
      damageTriggers.unshift({
        deals_damage: false,
        on_damage: { event, target: "self", ...(on === "fatalDamage" && { filters: { test: "has_damage", value: "fatal" } }) },
      });
      groups[event] = { "minecraft:transformation": { into, delay: { value: delayTicks / 20 } } };
      events[event] = { add: { component_groups: [event] } };
    }
    if (damageTriggers.length) components["minecraft:damage_sensor"] = { triggers: damageTriggers };
    const ai = createBedrockAI(c.id, d, target, groups, events);
    if (!d.stateMachine) ai.add(components, d.behaviors ?? []);
    const property = c.id + ":state";
    const states = effectiveStates(d);
    const customIds=[...new Set([...d.behaviors??[],...states.flatMap(state=>state.behaviors)].flatMap(goal=>goal.kind==="custom"?[goal.id]:[]))];
    const visuals = d.client?.properties ?? [];
    if (target === "netease" && visuals.length) throw Error("Viewer visuals require Bedrock Script API or Java");
    const layout = propertyLayout(c.id, d);
    const viewerProperties = Object.fromEntries(visuals.filter(p => !layout.fields[p.key]).map(({key, initial, range}) => [
      c.id + ":rw_view_" + key,
      range && typeof initial === "number"
        ? { type: "float", default: floatLiteral(initial), range: range.map(floatLiteral), client_sync: true }
        : { type: "bool", default: initial, client_sync: true },
    ]));
    const customProperties=Object.fromEntries(customIds.map(id=>[c.id+":rw_goal_"+id,{type:"bool",default:false,client_sync:false}]));
    const group = (name: string) => c.id + ":rw_state_" + name;
    const stateIndex = nativeStateId;
    const secondary = Object.entries(d.parallelActions ?? {});
    const actionProperties = Object.fromEntries([...new Set(secondary.map(([,action]) => action.channel))].map(channel => [
      c.id + ":" + actionProperty(channel),
      { type: "int", range: [0, 16777215], default: nativeStateId("idle"), client_sync: true },
    ]));
    for (const [name, action] of secondary) {
      const property = c.id + ":" + actionProperty(action.channel);
      events[c.id + ":" + actionStartEvent(name)] = { set_property: { [property]: nativeStateId(name) } };
      events[c.id + ":" + actionStopEvent(action.channel)] = { set_property: { [property]: nativeStateId("idle") } };
    }
    const timeline=bedrockEntityTimeline(c.id,d,groups,events);
    const apply = (name: string) => ({
      remove: {
        component_groups: [...states.map((state) => group(state.name)), ...ai.conditionalGroups,...timeline.groupNames],
      },
      add: { component_groups: [group(name),...(timeline.entries.get(name)?.first?[timeline.entries.get(name)!.first!]:[])] },
      set_property: { [property]: stateIndex(name),...Object.fromEntries(customIds.map(id=>[c.id+":rw_goal_"+id,false])),...(timeline.enabled?{[timeline.property]:timeline.entries.get(name)?.stage??0}:{}) },
      ...(timeline.entries.get(name)?.commands.length?{queue_command:{command:timeline.entries.get(name)!.commands}}:{}),
    });
    for (const state of states) {
      const values: Record<string, unknown> = { "minecraft:movement": { value: state.movement } };
      ai.add(values, state.behaviors, state.name);
      if (state.after&&!timeline.entries.has(state.name))
        values["minecraft:timer"] = {
          looping: false,
          time: state.after.ticks / 20,
          time_down_event: { event: c.id + ":" + state.after.event, target: "self" },
        };
      groups[group(state.name)] = values;
    }
    if (ai.triggers.length) components["minecraft:environment_sensor"] = { triggers: ai.triggers };
    if (d.stateMachine) events["minecraft:entity_spawned"] = apply(d.stateMachine.initial);
    if (d.breeding) {
      const baby = c.id + ":rw_baby",
        adult = c.id + ":rw_adult",
        type = c.id + ":" + d.id;
      groups[baby] = {
        "minecraft:is_baby": {},
        "minecraft:scale": { value: 0.5 },
        "minecraft:ageable": {
          duration: 1200,
          feed_items: d.breeding.foods,
          grow_up: { event: "minecraft:ageable_grow_up", target: "self" },
        },
      };
      groups[adult] = {
        "minecraft:breedable": {
          require_tame: false,
          breed_items: d.breeding.foods,
          breeds_with: {
            mate_type: type,
            baby_type: type,
            breed_event: { event: "minecraft:entity_born", target: "baby" },
          },
        },
      };
      const initial = d.stateMachine ? apply(d.stateMachine.initial) : undefined;
      events["minecraft:entity_spawned"] = {
        sequence: [...(initial ? [initial] : []), { add: { component_groups: [adult] } }],
      };
      events["minecraft:entity_born"] = {
        sequence: [
          ...(initial ? [initial] : []),
          { remove: { component_groups: [adult] }, add: { component_groups: [baby] } },
        ],
      };
      events["minecraft:ageable_grow_up"] = {
        remove: { component_groups: [baby] },
        add: { component_groups: [adult] },
      };
    }
    for (const [name, event] of Object.entries(d.events ?? {})) {
      const response = {
        sequence: [
          ...(event.to
            ? [
                {
                  filters: {
                    test: "int_property",
                    subject: "self",
                    domain: property,
                    operator: "!=",
                    value: stateIndex(event.to),
                  },
                  ...apply(event.to),
                },
              ]
            : []),
          { queue_command: { command: "scriptevent " + c.id + ":rw_entity_event " + name } },
        ],
      };
      const filters = event.from
        ? {
            any_of: event.from.map((state) => ({
              test: "int_property",
              subject: "self",
              domain: property,
              value: stateIndex(state),
            })),
          }
        : undefined;
      events[c.id + ":" + name] = filters ? { sequence: [{ filters, ...response }] } : response;
    }
    for(const state of states)events[c.id+":rw_set_state_"+state.name]={sequence:[{filters:{test:"int_property",subject:"self",domain:property,operator:"!=",value:stateIndex(state.name)},...apply(state.name)}]};
    const path =
      (target === "netease" ? "behavior_pack/" : c.id + "_BP/") + "entities/" + d.id + ".json";
    if (Object.keys(files).some((key) => key.toLowerCase() === path.toLowerCase()))
      throw Error("Duplicate entity resource: " + path);
    const properties = {
      ...viewerProperties,
      ...Object.fromEntries(Object.entries(layout.defaults).map(([name, initial]) =>
        [name, {type:"int", range:[0, 16777215], default:initial, client_sync:true}])),
      ...customProperties,
      ...actionProperties,
      ...(states.length ? {[property]: {
        type: "int", range: [0, 16777215], default: stateIndex(d.stateMachine!.initial), client_sync: true,
      }} : {}),
      ...(timeline.enabled ? {[timeline.property]: {type:"int", range:[0,timeline.maxStage], default:0, client_sync:false}} : {}),
    };
    const count = Object.keys(properties).length;
    if (target === "bedrock" && count > 32)
      throw Error(c.id + ":" + d.id + " needs " + count + "/32 Bedrock entity properties after packing (" +
        Object.keys(layout.defaults).length + " packed, " + Object.keys(viewerProperties).length +
        " individual visuals, " + customIds.length + " goals, " + Object.keys(actionProperties).length +
        " parallel channels, state=" + Number(!!states.length) + ", timeline=" + Number(timeline.enabled) + ")");
    files[path] = JSON.stringify(
      {
        format_version: target === "netease" ? "1.16.0" : "1.21.0",
        "minecraft:entity": {
          description: {
            identifier: c.id + ":" + d.id,
            is_spawnable: d.spawnable ?? true,
            is_summonable: true,
            ...(count ? {properties} : {}),
          },
          components,
          ...(Object.keys(groups).length ? { component_groups: groups } : {}),
          ...(Object.keys(events).length ? { events } : {}),
        },
      },
      null,
      2,
    );
    if (d.client || bedrockEntityLayer(d)) {
      if (!projectAssets(c)) throw Error("Client entity requires shared assets/: " + d.id);
      const prefix=target === "netease" ? "resource_pack/" : c.id + "_RP/";
      const clientPath = prefix +
        "entity/" +
        d.id +
        ".entity.json";
      if (Object.keys(files).some((key) => key.toLowerCase() === clientPath.toLowerCase()))
        throw Error("Duplicate entity resource: " + clientPath);
      // Missing colors render as a black silhouette on Bedrock.
      const egg = d.client?.spawnEgg ?? { base: "#61839F", spots: "#E6F6FF" };
      files[clientPath] = JSON.stringify(
        {
          format_version: "1.10.0",
          "minecraft:client_entity": {
            description: {
              identifier: c.id + ":" + d.id,
              ...(d.spawnable === false ? {} : {
                spawn_egg: { base_color: egg.base, overlay_color: egg.spots },
              }),
              ...bedrockEntityVisuals(c,d,files,prefix,particleDefinitions),
            },
          },
        },
        null,
        2,
      );
    }
  }
}
