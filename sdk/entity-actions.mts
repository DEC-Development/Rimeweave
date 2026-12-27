import type { EntityRef } from "./resource.mts";
import { entityInstance } from "./entity-instance.mts";
import type { EntityBehavior } from "./entity-ai.mts";
import { motion as animation } from "./motion.mts";
import type { EntityProperties } from "./entity.mts";
import type { EntityPlan, EntityEvent, EntityState } from "./entity-plan.mts";
import type { Entity } from "./runtime.d.mts";
import type { ScriptResult, TickScope } from "./script.mts";
import type {
  AnimationController,
  AnimationPlayback,
  AnimationPose,
  AnimationContext,
  EntityClientDefinition,
  EntityRenderLayer,
} from "./entity-visuals.mts";

type Clip = string | AnimationPlayback;
export interface ActionControl<Name extends string = string> {
  /** Current action on a channel, or undefined for an inactive secondary channel. */
  current(channel?: string): Name | "idle" | undefined;
  isRunning(name: Name | "idle"): boolean;
  /** A busy channel can be replaced by explicitly requesting interruption. */
  start(name: Name | "idle", options?: { interrupt?: boolean }): boolean;
  stop(channel?: string): boolean;
  stopAll(): void;
}

export type ActionActor<Name extends string = string> = Omit<Entity, "actions"> & {
  readonly actions: ActionControl<Name>;
};

type Decision<Name extends string, Self = ActionActor<Name>> = (
  entity: Self,
  current: Name,
) => Name | undefined | void;

/** A reusable native action. Its clock advances independently of rendering. */
type Ranged = Extract<EntityBehavior, { kind: "rangedAttack" }>;
type Tempt = Extract<EntityBehavior, { kind: "tempt" }>;
type Goal = Exclude<EntityBehavior, Ranged | Tempt>
  | (Omit<Ranged, "projectile"> & { projectile: Ranged["projectile"] | EntityRef })
  | ReturnType<typeof import("./entity-ai.mts").ai.tempt>;
type Properties = Omit<EntityProperties, "transform" | "behaviors"> & {
  behaviors?: Goal[];
  transform?: Omit<NonNullable<EntityProperties["transform"]>, "into"> & { into: string | EntityRef };
};

export interface EntityAction<Name extends string = string, Self = ActionActor<Name>>
  extends
    Pick<Properties, "movement" | "behaviors">,
    Pick<AnimationPose, "blendTicks" | "effects" | "attachments"> {
  /** The main channel owns movement and goals. Other channels can run concurrently. */
  channel?: string;
  onEnter?(self: Self): void;
  onExit?(self: Self): void;
  onTick?(self: Self): void;
  /** Action-scoped script; waits are canceled when this action exits. */
  run?(self: Self & TickScope): ScriptResult;
  /** Without a duration the action runs until interrupted. */
  duration?: number;
  /** Timed actions return to idle unless chained to another action. */
  next?: Name;
  play?: Clip | readonly Clip[];
  layers?: readonly Omit<EntityRenderLayer, "when">[];
  timeline?: readonly EntityActionCue<Self>[];
}

type CueRun<Self> = (
  self: Self,
  cue: import("./entity-visuals.mts").AnimationCueContext,
) => void;
type EntityActionCue<Self> = { tick: number } & (
  | { effect: import("./entity-visuals.mts").AnimationEffect; run?: CueRun<Self> }
  | { effect?: import("./entity-visuals.mts").AnimationEffect; run: CueRun<Self> }
);

export interface Locomotion {
  idle: Clip;
  walk: Clip;
  blendTicks?: number;
}

export interface ActionModel extends Omit<EntityClientDefinition, "controller" | "animate"> {
  locomotion?: Locomotion;
  /** Live chains use the model pivots and are active throughout all main actions. */
  ik?: readonly import("./kinematics.mts").JointChain[];
}

export type ActionEntity<Name extends string, Self = ActionActor<NoInfer<Name>>> = Properties & {
  actions: Record<Name, EntityAction<NoInfer<Name> | "idle", Self>>;
  on?: {
    /** Runs on the attacker after a successful native melee hit. */
    hit?: NoInfer<Name> | "idle" | Decision<NoInfer<Name> | "idle", Self>;
    hurt?: NoInfer<Name> | "idle" | Decision<NoInfer<Name> | "idle", Self>;
    interact?: NoInfer<Name> | "idle" | Decision<NoInfer<Name> | "idle", Self>;
    tick?: Decision<NoInfer<Name> | "idle", Self>;
    load?(entity: Self, resources: import("./scope.mts").EntityResources): void;
    unload?(entity: Self, reason?: "unload" | "dispose"): void;
    change?(entity: Self, previous?: string, current?: string): void;
  };
  client?: ActionModel;
};

export type SimpleEntity<Self = Entity> = Properties & {
  actions?: never;
  client?: Omit<ActionModel, "locomotion" | "ik">;
  on?: Partial<Record<"hurt" | "interact" | "tick", (self: Self) => void>> & {
    load?(self: Self, resources: import("./scope.mts").EntityResources): void;
    unload?(entity: Self, reason?: "unload" | "dispose"): void;
  };
};

function locomotion({ idle, walk, blendTicks }: Locomotion): AnimationController {
  const busy = (self: AnimationContext) => self.behavior !== "idle";
  return {
    initial: "idle",
    states: {
      idle: {
        play: [idle],
        blendTicks,
        transitions: [
          { to: "busy", when: busy },
          { to: "walking", when: (self) => self.moving },
        ],
      },
      walking: {
        play: [walk],
        blendTicks,
        transitions: [
          { to: "busy", when: busy },
          { to: "idle", when: (self) => !self.moving },
        ],
      },
      busy: { transitions: [{ to: "idle", when: (self) => self.behavior === "idle" }] },
    },
  };
}

/** The same lowering runs during static discovery and registration in the game. */
export function lowerEntityActions(input: SimpleEntity | ActionEntity<string>, namespace = "preview"): EntityPlan {
  function goals(list?: Goal[]): EntityBehavior[] | undefined {
    return list?.map(goal => {
      if (goal.kind === "rangedAttack")
        return { ...goal, projectile: typeof goal.projectile === "string" ? goal.projectile : `${namespace}:${goal.projectile.id}` as const };
      if (goal.kind === "tempt")
        return { ...goal, items: goal.items.map(item => typeof item === "string" ? item : `${namespace}:${item.id}` as const) };
      return goal;
    });
  }
  function properties({ behaviors, transform, ...rest }: Properties): EntityProperties {
    return { ...rest, ...(behaviors && { behaviors: goals(behaviors) }),
      ...(transform && { transform: { ...transform, into: typeof transform.into === "string" ? transform.into : namespace + ":" + transform.into.id } }) };
  }
  if (
    ["stateMachine", "events", "triggers", "controller"].some((key) => key in input) ||
    (input.client && ("controller" in input.client || "animate" in input.client))
  )
    throw Error("Use actions, on and client.locomotion for " + input.id);
  const instance = entityInstance(input);
  if (!("actions" in input)) {
    const { on, ...base } = input as SimpleEntity;
    if (base.client && "locomotion" in base.client)
      throw Error("Locomotion requires actions: " + input.id);
    const result: EntityPlan = properties(base);
    for (const [key, fn] of Object.entries(on ?? {})) {
      if (typeof fn !== "function") throw Error("Expected a script callback: " + key);
      if (key === "hurt" || key === "interact") {
        (result.events ??= {})[key] = { run: (self) => on![key]!(instance(self)) };
        (result.triggers ??= {})[key] = key;
      } else if (!["tick", "load", "unload"].includes(key))
        throw Error("Unknown entity hook: " + key);
    }
    if (on?.tick || on?.load || on?.unload)
      result.controller = (self, resources) => ({
        onTick: on.tick && (() => on.tick!(instance(self))),
        onAttach: on.load && (() => on.load!(instance(self), resources)),
        onDetach: on.unload && ((reason) => on.unload!(instance(self), reason)),
      });
    return result;
  }
  const { actions, on, client, ...base } = input as ActionEntity<string>;
  if (
    !actions ||
    typeof actions !== "object" ||
    Array.isArray(actions) ||
    !Object.keys(actions).length
  )
    throw Error("Expected named actions for " + input.id);
  if (
    on !== undefined &&
    (!on ||
      typeof on !== "object" ||
      Array.isArray(on) ||
      Object.keys(on).some(
        (key) => !["hit", "hurt", "interact", "tick", "change", "load", "unload"].includes(key),
      ) ||
      (on.tick !== undefined && typeof on.tick !== "function") ||
      (on.change !== undefined && typeof on.change !== "function") ||
      (on.load !== undefined && typeof on.load !== "function") ||
      (on.unload !== undefined && typeof on.unload !== "function"))
  )
    throw Error("Invalid action decision for " + input.id);
  const states: Record<string, EntityState> = { idle: {} };
  const events: Record<string, EntityEvent> = {};
  const triggers: EntityPlan["triggers"] = {};
  const layers: EntityRenderLayer[] = [];
  const parallel: NonNullable<EntityPlan["parallelActions"]> = {};
  const channel = (name: string) => actions[name]?.channel ?? "main";
  const actor = (self: Entity) => instance(self) as ActionActor;

  function known(name: string) {
    if (typeof name !== "string" || (name !== "idle" && !Object.hasOwn(actions, name)))
      throw Error("Unknown action for " + input.id + ": " + name);
    return name;
  }
  for (const [name, action] of Object.entries(actions)) {
    if (
      !/^[a-z][a-z0-9_]{0,31}$/.test(name) ||
      !action ||
      typeof action !== "object" ||
      Array.isArray(action)
    )
      throw Error("Invalid action: " + name);
    const {
      duration,
      next,
      play,
      layers: overlays,
      timeline,
      blendTicks,
      effects,
      attachments,
      movement,
      behaviors,
      onEnter,
      onExit,
      onTick,
      run,
    } = action;
    const lane = channel(name);
    if (!/^[a-z][a-z0-9_]{0,19}$/.test(lane) || (name === "idle" && lane !== "main"))
      throw Error("Invalid action channel: " + name);
    if (lane !== "main" && (movement !== undefined || behaviors !== undefined))
      throw Error("Movement and behaviors belong to the main action channel: " + name);
    if (timeline !== undefined && !Array.isArray(timeline))
      throw Error("Invalid timeline: " + name);
    for (const fn of [onEnter, onExit, onTick, run])
      if (fn !== undefined && typeof fn !== "function")
        throw Error("Invalid action callback: " + name);
    const wrap = (fn: ((self: ActionActor) => void) | undefined) =>
      fn && ((self: Entity) => fn(actor(self)));
    const state: EntityState = {
      movement,
      behaviors: goals(behaviors),
      run: run && ((self: Entity & TickScope) => run(instance(self) as ActionActor & TickScope)),
      onEnter: wrap(onEnter),
      onExit: wrap(onExit),
      onTick: wrap(onTick),
      timeline: timeline?.map((cue) => ({
        ...cue,
        run:
          cue.run &&
          ((self: Entity, context: import("./entity-visuals.mts").AnimationCueContext) =>
            cue.run!(actor(self), context)),
      })) as EntityState["timeline"],
    };
    if (lane === "main") states[name] = state;
    else parallel[name] = { channel: lane, duration, next, state };
    if (duration !== undefined) {
      if (!Number.isInteger(duration) || duration < 1 || duration > 2147483647 || next === name)
        throw Error("Invalid duration or self-chain for action " + name);
      if (next !== undefined && channel(known(next)) !== lane)
        throw Error("Action next must stay on the same channel: " + name);
      if (lane === "main") {
        const event = "finish_" + name;
        state.after = { ticks: duration, event };
        events[event] = { from: [name], to: known(next ?? "idle") };
      }
    } else if (action.next !== undefined) throw Error("Action next requires duration: " + name);
    for (const cue of timeline ?? []) {
      if (
        !cue ||
        (!cue.run && !cue.effect) ||
        (cue.run !== undefined && typeof cue.run !== "function")
      )
        throw Error("Invalid timeline cue: " + name);
      if (
        !Number.isInteger(cue.tick) ||
        cue.tick < 0 ||
        cue.tick > 2147483647 ||
        (duration !== undefined && cue.tick >= duration)
      )
        throw Error("Timeline tick outside action " + name + ": " + cue.tick);
    }
    const cues = timeline?.flatMap(({ tick, effect }) => (effect ? [{ tick, effect }] : []));
    if (play || effects || attachments || cues?.length || blendTicks !== undefined) {
      if (!client) throw Error("Action visuals require a client model: " + name);
      if (name === "idle" && play && client.locomotion)
        throw Error("Idle playback conflicts with locomotion");
      state.animation = {
        play: play === undefined ? [] : Array.isArray(play) ? play : [play],
        blendTicks,
        effects,
        attachments,
        cues,
      };
    }
    for (const layer of overlays ?? []) {
      if (!client || "when" in layer) throw Error("Invalid action layer: " + name);
      const when = Object.assign((self: AnimationContext) => self.behavior === name, {
        $action: name,
        $actionChannel: lane,
      });
      layers.push({ ...layer, when });
    }
  }
  function decide(entity: Entity, choose: Decision<string>) {
    const current = entity.state ?? "idle";
    const next = choose(actor(entity), current);
    if (next !== undefined && !actor(entity).actions.isRunning(known(next)))
      actor(entity).actions.start(next, { interrupt: true });
  }
  for (const source of ["hurt", "interact"] as const) {
    const route = on?.[source];
    if (route === undefined) continue;
    triggers[source] = source;
    events[source] =
      typeof route === "function"
        ? { run: (entity) => decide(entity, route) }
        : channel(known(route)) === "main"
          ? { to: route }
          : {
              run: (entity) => {
                actor(entity).actions.start(route, { interrupt: true });
              },
            };
  }
  const hit = on?.hit;
  if (typeof hit === "string") known(hit);
  const tick = on?.tick;
  const result: EntityPlan = {
    ...properties(base),
    ...(hit !== undefined && { onMeleeHit(entity: Entity) {
      decide(entity, typeof hit === "function" ? hit : () => hit);
    }}),
    stateMachine: { initial: "idle", states },
    events,
    triggers,
    ...(Object.keys(parallel).length ? { parallelActions: parallel } : {}),
  };
  const change = on?.change;
  if (tick || change || on?.load || on?.unload)
    result.controller = (entity, resources) => ({
      onAttach: on?.load && (() => on.load!(actor(entity), resources)),
      onDetach: on?.unload && ((reason) => on.unload!(actor(entity), reason)),
      onTick: tick && (() => decide(entity, tick)),
      onStateChange: change && ((previous, current) => change(actor(entity), previous, current)),
    });
  if (client) {
    const { locomotion: motion, ik, ...model } = client;
    if(ik?.length){
      const bones=ik.flatMap(chain=>chain.bones);
      if(new Set(bones).size!==bones.length)throw Error("IK chains cannot share joints");
      if(model.clips?.rw_ik)throw Error("Reserved IK clip rw_ik");
      const tracks = ik.flatMap(chain=>chain.bones.map((bone,i)=>animation.rotate(bone,...chain.channels[i])));
      const properties = ik.flatMap(chain=>chain.channels.flatMap(axes=>[...axes]));
      model.properties=[...(model.properties??[]),...properties];
      model.clips={...model.clips,rw_ik: { ...animation.loop(animation.clip(20,...tracks)), drivenChains: ik.map(chain=>chain.bones) }};
      for(const state of Object.values(states)){
        state.animation={...state.animation, play:[...(state.animation?.play??[]),"rw_ik"]};
      }
    }
    result.client = {
      ...model,
      ...(motion && { controller: locomotion(motion) }),
      ...(layers.length && {
        render: { ...model.render, layers: [...(model.render?.layers ?? []), ...layers] },
      }),
    };
  }
  return result;
}
