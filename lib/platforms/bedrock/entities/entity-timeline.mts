import type { EntityPlan } from "../../../../sdk/entity-plan.mts";
import { animationCueEvent, nativeAnimationCues } from "../../../../sdk/entity-timeline.mts";
import { nativeStateId } from "../../../../sdk/entity-runtime.mts";

/** A single active native timer advances through the callback and state-exit milestones. */
export function bedrockEntityTimeline(
  namespace: string,
  entity: EntityPlan,
  groups: Record<string, Record<string, unknown>>,
  events: Record<string, unknown>,
) {
  const property = namespace + ":rw_timeline_stage",
    stateProperty = namespace + ":state";
  const groupNames: string[] = [];
  const entries = new Map<string, { first?: string; stage: number; commands: string[] }>();
  let nextId = 1;
  for (const [name, state] of Object.entries(entity.stateMachine?.states ?? {})) {
    const cues = nativeAnimationCues(state);
    if (!cues.length) continue;
    const command = (index: number) =>
      `scriptevent ${namespace}:rw_entity_event ${animationCueEvent(name, index)}`;
    const points = [
      ...new Set([
        ...cues.filter((cue) => cue.tick > 0).map((cue) => cue.tick),
        ...(state.after ? [state.after.ticks] : []),
      ]),
    ].sort((a, b) => a - b);
    const stages = points.map((tick) => ({
      tick,
      id: nextId++,
      group: `${namespace}:rw_timeline_${name}_${tick}`,
      event: `${namespace}:rw_timeline_${name}_${tick}`,
    }));
    entries.set(name, {
      first: stages[0]?.group,
      stage: stages[0]?.id ?? 0,
      commands: cues.filter((cue) => cue.tick === 0).map((cue) => command(cue.index)),
    });
    for (const [i, stage] of stages.entries()) {
      groupNames.push(stage.group);
      const previous = stages[i - 1]?.tick ?? 0,
        next = stages[i + 1];
      groups[stage.group] = {
        "minecraft:timer": {
          looping: false,
          time: (stage.tick - previous) / 20,
          time_down_event: { event: stage.event, target: "self" },
        },
      };
      const commands = cues
        .filter((cue) => cue.tick === stage.tick)
        .map((cue) => command(cue.index));
      events[stage.event] = {
        sequence: [
          {
            filters: {
              all_of: [
                {
                  test: "int_property",
                  subject: "self",
                  domain: stateProperty,
                  value: nativeStateId(name),
                },
                { test: "int_property", subject: "self", domain: property, value: stage.id },
              ],
            },
            sequence: [
              {
                remove: { component_groups: [stage.group] },
                ...(next ? { add: { component_groups: [next.group] } } : {}),
                set_property: { [property]: next?.id ?? 0 },
              },
              ...(commands.length ? [{ queue_command: { command: commands } }] : []),
              ...(state.after?.ticks === stage.tick
                ? [{ trigger: namespace + ":" + state.after.event }]
                : []),
            ],
          },
        ],
      };
    }
  }
  return {
    entries,
    groupNames,
    property,
    enabled: entries.size > 0,
    maxStage: Math.max(1, nextId - 1),
  };
}
