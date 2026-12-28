import { nativeDamageCauses } from "./resistance.mts";
import type { EntityPlan } from "../../../sdk/entity-plan.mts";
import type { EntityBehavior } from "../../../sdk/entity.mts";
import { controls, isTargetGoal, validateBehaviorParameters, validateFoods } from "./ai.mts";
import { nativeStateId } from "../../../sdk/entity-runtime.mts";

const nonnegative = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;
const record = (value: unknown) => !!value && typeof value === "object" && !Array.isArray(value);

export function validateEntityBehavior(
  id: string,
  movement: number | undefined,
  behaviors: EntityBehavior[] | undefined,
) {
  if (behaviors !== undefined && !Array.isArray(behaviors))
    throw Error("Invalid behaviors for " + id);
  const kinds = new Set<string>();
  const accepted: EntityBehavior[] = [];
  for (const behavior of behaviors ?? []) {
    if (
      !behavior ||
      !Number.isInteger(behavior.priority) ||
      behavior.priority < 0 ||
      behavior.priority > 2147483647
    )
      throw Error("Invalid behavior priority for " + id);
    validateBehaviorParameters(id, behavior);
    const kind=behavior.kind==="custom"?"custom:"+behavior.id:behavior.kind;
    if (kinds.has(kind)) throw Error("Duplicate behavior kind for " + id);
    kinds.add(kind);
    if (controls(behavior).includes("move") && !movement && behavior.kind!=="summon"&&behavior.kind!=="custom"&&behavior.kind!=="rangedAttack"&&behavior.kind!=="randomLook")
      throw Error(
        behavior.kind === "wander"
          ? "Wander requires movement for " + id
          : "Moving behavior requires movement for " + id,
      );
    for (const other of accepted)
      if (
        other.priority === behavior.priority &&
        ((isTargetGoal(behavior) && isTargetGoal(other)) ||
          controls(behavior).some((flag) => controls(other).includes(flag)))
      )
        throw Error(
          "Conflicting equal-priority goals for " + id + ": " + other.kind + " / " + behavior.kind,
        );
    accepted.push(behavior);
  }
}

export function effectiveStates(entity: EntityPlan) {
  return Object.entries(entity.stateMachine?.states ?? {}).map(([name, state]) => ({
    name,
    movement: state.movement ?? entity.movement ?? 0,
    behaviors: state.behaviors ?? entity.behaviors ?? [],
    after: state.after,
  }));
}

export function validateEntityStateMachine(entity: EntityPlan) {
  if (entity.transform) {
    const { on, into, delayTicks = 0 } = entity.transform;
    if (!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(into) || !["hurt", "fatalDamage"].includes(on) ||
        !Number.isSafeInteger(delayTicks) || delayTicks < 0 || (on === "hurt" && delayTicks > 0))
      throw Error("Invalid entity transformation: " + entity.id);
  }
  if (entity.fuse && (!Number.isSafeInteger(entity.fuse.ticks) || entity.fuse.ticks < 0 ||
      !nonnegative(entity.fuse.explosion?.power) || entity.fuse.explosion.power > 128))
    throw Error("Invalid entity fuse: " + entity.id);
  if (entity.rideable) {
    const { seat, taming, control } = entity.rideable;
    for (const position of [seat, taming?.seat])
      if (position && (position.length !== 3 || position.some(v => !Number.isFinite(v) || Math.abs(v) > 16)))
        throw Error("Invalid entity seat: " + entity.id);
    if ((control !== false || taming) && ((entity.navigation ?? "walk") !== "walk" || !entity.movement))
      throw Error("Controlled riding requires walking navigation and movement: " + entity.id);
    if (taming) {
      const foods = Object.entries(taming.growthFoods ?? {});
      validateFoods([taming.item, ...foods.map(([id]) => id)], entity.id);
      if (foods.some(([, n]) => !nonnegative(n) || n === 0 || n > 1) ||
          (taming.angerTicks !== undefined && (!Number.isSafeInteger(taming.angerTicks) || taming.angerTicks <= 0)) ||
          !nonnegative(taming.probability) || taming.probability > 1 || !Number.isSafeInteger(taming.growthTicks) ||
          taming.growthTicks <= 0 || taming.growthTicks > 2147483647 || !nonnegative(taming.health) || !taming.health ||
          (taming.movement !== undefined && !nonnegative(taming.movement)) ||
          (taming.attackDamage !== undefined && !nonnegative(taming.attackDamage)))
        throw Error("Invalid taming parameters: " + entity.id);
    }
  }
  for(const [cause,value] of Object.entries(entity.damageResistance??{}))if(!Object.hasOwn(nativeDamageCauses,cause)||typeof value!=="number"||!Number.isFinite(value)||value< -1||value>1)throw Error("Invalid native damage resistance: "+entity.id);
  if (entity.attackDamage !== undefined && !nonnegative(entity.attackDamage))
    throw Error("Invalid attack damage: " + entity.id);
  if (
    entity.followRange !== undefined &&
    (!nonnegative(entity.followRange) || entity.followRange === 0)
  )
    throw Error("Invalid follow range: " + entity.id);
  if (entity.breeding) validateFoods(entity.breeding.foods, entity.id);
  for (const behavior of [
    ...(entity.behaviors ?? []),
    ...Object.values(entity.stateMachine?.states ?? {}).flatMap((state) => state.behaviors ?? []),
  ]) {
    if ((behavior.kind === "breed" || behavior.kind === "followParent") && !entity.breeding)
      throw Error("Breeding goal requires breeding definition: " + entity.id);
    if (behavior.kind === "meleeAttack" && !(entity.attackDamage && entity.attackDamage > 0))
      throw Error("Melee behavior requires positive attackDamage: " + entity.id);
  }
  if (entity.controller !== undefined && typeof entity.controller !== "function")
    throw Error("Invalid entity controller: " + entity.id);
  const machine = entity.stateMachine;
  if (machine !== undefined) {
    if (!record(machine) || !record(machine.states))
      throw Error("Invalid state machine for " + entity.id);
    const names = Object.keys(machine.states);
    if (!names.length || names.some((name) => !/^[a-z][a-z0-9_]{0,31}$/.test(name)))
      throw Error("Expected named entity states for " + entity.id);
    if (new Set(names.map(nativeStateId)).size !== names.length)
      throw Error(
        "Native entity state ID collision for " + entity.id + "; rename one of the states",
      );
    if (typeof machine.initial !== "string" || !Object.hasOwn(machine.states, machine.initial))
      throw Error("Unknown initial state for " + entity.id);
    for (const [name, state] of Object.entries(machine.states)) {
      if (!record(state)) throw Error("Invalid state " + name);
      if (state.movement !== undefined && !nonnegative(state.movement))
        throw Error("Invalid state movement: " + name);
      validateEntityBehavior(
        entity.id + "/" + name,
        state.movement ?? entity.movement,
        state.behaviors ?? entity.behaviors,
      );
      if (
        state.after !== undefined &&
        (!record(state.after) ||
          !Number.isInteger(state.after.ticks) ||
          state.after.ticks < 1 ||
          state.after.ticks > 2147483647 ||
          typeof state.after.event !== "string" ||
          !Object.hasOwn(entity.events ?? {}, state.after.event))
      )
        throw Error("Invalid state timer: " + name);
      for (const callback of ["onEnter", "onExit", "onTick", "run"] as const)
        if (state[callback] !== undefined && typeof state[callback] !== "function")
          throw Error("Invalid state callback: " + name + "/" + callback);
      if (state.timeline && state.animation?.cues?.some(cue => cue.run))
        throw Error("Cannot mix gameplay and animation callback timelines: " + name);
      for(const cue of state.timeline ?? state.animation?.cues ?? []){
        if(!Number.isInteger(cue.tick)||cue.tick<0||cue.tick>2147483647||(!cue.effect&&!cue.run)||cue.run!==undefined&&typeof cue.run!=="function")throw Error("Invalid behavior animation cue: "+name);
        if(cue.run&&state.after&&cue.tick>state.after.ticks)throw Error("Animation callback occurs after behavior exits: "+name);
      }
    }
  }
  const channels = new Map<string, Set<number>>();
  for (const [name, action] of Object.entries(entity.parallelActions ?? {})) {
    if (!machine || Object.hasOwn(machine.states,name) || action.channel === "main" ||
        !/^[a-z][a-z0-9_]{0,19}$/.test(action.channel) ||
        !/^[a-z][a-z0-9_]{0,31}$/.test(name) ||
        action.state.movement !== undefined || action.state.behaviors !== undefined)
      throw Error("Invalid parallel action: " + name);
    const ids = channels.get(action.channel) ?? new Set([nativeStateId("idle")]);
    if (ids.has(nativeStateId(name))) throw Error("Native action ID collision: " + name);
    ids.add(nativeStateId(name)); channels.set(action.channel,ids);
  }
  if (entity.events !== undefined && !record(entity.events))
    throw Error("Invalid entity events for " + entity.id);
  for (const [name, event] of Object.entries(entity.events ?? {})) {
    if (!/^[a-z][a-z0-9_]{0,63}$/.test(name) || name.startsWith("rw_"))
      throw Error("Invalid entity event name: " + name);
    if (!record(event)) throw Error("Invalid entity event: " + name);
    if (
      event.to !== undefined &&
      (typeof event.to !== "string" || !machine || !Object.hasOwn(machine.states, event.to))
    )
      throw Error("Unknown target state for event " + name);
    if (
      event.from !== undefined &&
      (!machine ||
        !Array.isArray(event.from) ||
        !event.from.length ||
        event.from.some(
          (state) => typeof state !== "string" || !Object.hasOwn(machine.states, state),
        ))
    )
      throw Error("Invalid source states for event " + name);
    if (event.run !== undefined && typeof event.run !== "function")
      throw Error("Invalid callback for event " + name);
  }
  if (entity.triggers !== undefined) {
    if (
      !record(entity.triggers) ||
      Object.keys(entity.triggers).some((key) => key !== "hurt" && key !== "interact")
    )
      throw Error("Unknown entity trigger for " + entity.id);
    for (const event of Object.values(entity.triggers))
      if (typeof event !== "string" || !Object.hasOwn(entity.events ?? {}, event))
        throw Error("Unknown event in entity trigger for " + entity.id);
  }
}
