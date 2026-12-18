import { projectAssets } from "../../project/assets.mts";
import type { EntityDefinition, EntityBehavior } from "../../../sdk/entity.mts";
import type { Config } from "../../project/types.mts";
import type { Files } from "../../build/artifacts.mts";
import { effectiveStates } from "../../compiler/entities/validate.mts";
import { nativeStateId } from "../../../sdk/entity-runtime.mts";

/** Emit entity behavior definitions. A resource-pack client entity is supplied separately. */
export function bedrockEntities(
  c: Config,
  defs: EntityDefinition[],
  files: Files,
  target: "bedrock" | "netease",
) {
  for (const d of defs) {
    if (target === "netease" && (d.stateMachine || d.events || d.triggers))
      throw Error("NetEase entity state machines and triggers are not implemented");
    const components: Record<string, unknown> = {
      "minecraft:health": { value: d.health, max: d.health },
      "minecraft:collision_box": { width: d.size.width, height: d.size.height },
      "minecraft:physics": { has_gravity: d.gravity ?? true, has_collision: true },
    };
    if (d.movement !== undefined || d.stateMachine) {
      components["minecraft:movement"] = { value: d.movement };
      components["minecraft:movement.basic"] = {};
      components["minecraft:navigation.walk"] = { can_path_over_water: true, avoid_water: true };
    }
    if (!d.stateMachine) for (const b of d.behaviors ?? []) addBehavior(components, b);
    if (d.triggers?.hurt)
      components["minecraft:damage_sensor"] = {
        triggers: [
          {
            deals_damage: true,
            on_damage: { event: c.id + ":" + d.triggers.hurt, target: "self" },
          },
        ],
      };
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
    const property = c.id + ":state";
    const states = effectiveStates(d);
    const group = (name: string) => c.id + ":rw_state_" + name;
    const stateIndex = nativeStateId;
    const apply = (name: string) => ({
      remove: { component_groups: states.map((state) => group(state.name)) },
      add: { component_groups: [group(name)] },
      set_property: { [property]: stateIndex(name) },
    });
    for (const state of states) {
      const values: Record<string, unknown> = { "minecraft:movement": { value: state.movement } };
      for (const behavior of state.behaviors) addBehavior(values, behavior);
      if (state.after)
        values["minecraft:timer"] = {
          looping: false,
          time: state.after.ticks / 20,
          time_down_event: { event: c.id + ":" + state.after.event, target: "self" },
        };
      groups[group(state.name)] = values;
    }
    if (d.stateMachine) events["minecraft:entity_spawned"] = apply(d.stateMachine.initial);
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
    const path =
      (target === "netease" ? "behavior_pack/" : c.id + "_BP/") + "entities/" + d.id + ".json";
    if (Object.keys(files).some((key) => key.toLowerCase() === path.toLowerCase()))
      throw Error("Duplicate entity resource: " + path);
    files[path] = JSON.stringify(
      {
        format_version: target === "netease" ? "1.16.0" : "1.21.0",
        "minecraft:entity": {
          description: {
            identifier: c.id + ":" + d.id,
            is_spawnable: d.spawnable ?? true,
            is_summonable: true,
            ...(states.length
              ? {
                  properties: {
                    [property]: {
                      type: "int",
                      range: [0, 16777215],
                      default: stateIndex(d.stateMachine!.initial),
                      client_sync: true,
                    },
                  },
                }
              : {}),
          },
          components,
          ...(states.length ? { component_groups: groups } : {}),
          ...(Object.keys(events).length ? { events } : {}),
        },
      },
      null,
      2,
    );
    if (d.client) {
      if (!projectAssets(c))
        throw Error("Client entity requires shared assets/: " + d.id);
      const clientPath =
        (target === "netease" ? "resource_pack/" : c.id + "_RP/") +
        "entity/" +
        d.id +
        ".entity.json";
      if (Object.keys(files).some((key) => key.toLowerCase() === clientPath.toLowerCase()))
        throw Error("Duplicate entity resource: " + clientPath);
      files[clientPath] = JSON.stringify(
        {
          format_version: "1.10.0",
          "minecraft:client_entity": {
            description: {
              identifier: c.id + ":" + d.id,
              materials: { default: d.client.material ?? "entity_alphatest" },
              textures: { default: d.client.texture },
              geometry: { default: d.client.geometry },
              ...(d.client.animations ? { animations: d.client.animations } : {}),
              ...(d.client.animate ? { scripts: { animate: d.client.animate } } : {}),
              render_controllers: [d.client.renderController ?? "controller.render.default"],
            },
          },
        },
        null,
        2,
      );
    }
  }
}
function addBehavior(components: Record<string, unknown>, b: EntityBehavior) {
  if (b.kind === "wander")
    components["minecraft:behavior.random_stroll"] = {
      priority: b.priority,
      speed_multiplier: b.speedMultiplier ?? 1,
    };
  else if (b.kind === "lookAtPlayer")
    components["minecraft:behavior.look_at_player"] = {
      priority: b.priority,
      look_distance: b.distance ?? 8,
      probability: b.probability ?? 0.02,
    };
}
