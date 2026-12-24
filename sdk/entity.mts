export type { VisualProperty, EntityVisuals, ViewerVisuals } from "./visual-property.mts";
export { surface } from "./surface.mts";
export type { WalkingOptions } from "./footing.mts";
export type { JointChain, ChainTarget, ChainPose } from "./kinematics.mts";
export { motion, definePlayerAnimation, type PlayerAnimation, type IKTarget, type IKChain, type MotionClip, type MotionCue, type MotionKey, type BoneMotion, type MotionVector } from "./motion.mts";
import { lowerEntityActions, type ActionEntity, type SimpleEntity } from "./entity-actions.mts";
export type { EntityAction, ActionEntity, ActionModel, Locomotion, ActionActor, ActionControl } from "./entity-actions.mts";
import type { EntityBehavior, EntityBreeding } from "./entity-ai.mts";
export { ai } from "./entity-ai.mts";
export type {
  EntityBehavior,
  EntityBreeding,
  EntityCondition,
  EntityPredicate,
  EntityDecisionContext,
  BehaviorControl,
  TargetFamily,
  EntityTarget,
  ScriptGoalOptions,
  ScriptGoalController,
} from "./entity-ai.mts";
import type { EntityPlan } from "./entity-plan.mts";
export type { AnimationContext, AnimationPredicate, AnimationClip, AnimationPlayback, AnimationPose, AnimationState, AnimationController, AnimationEffect, ModelLocator, EntityMaterial, EntityRenderLayer, EntityRendering, EntityClientDefinition } from "./entity-visuals.mts";
export type { AnimationAttachment, AnimationCueContext, BehaviorAnimationPose, BehaviorAnimationCue, VisualNumber } from "./entity-visuals.mts";

/** Cross-platform entity definition. Names belong to the project namespace. */
export interface EntityProperties {
  readonly wiki?: import("./wiki.mts").WikiNotes;
  id: string;
  health: number;
  /** Native per-entity health display. Range is in blocks. Texture paths omit .png. */
  bossBar?: {
    name: string;
    range?: number;
    darkenSky?: boolean;
    /** Bedrock family only. Other clients use their native boss bar. */
    skin?: { frame: `textures/${string}`; fill: `textures/${string}` };
  };
  size: { width: number; height: number };
  movement?: number;
  attackDamage?: number;
  /** Native knockback resistance, from 0 (normal) to 1 (fully resistant). */
  knockbackResistance?: number;
  /** Native pre-damage multiplier by cause. 1 means immune, negative means vulnerable. */
  damageResistance?: Readonly<Partial<Record<import("./game.mts").DamageCause, number>>>;
  followRange?: number;
  breeding?: EntityBreeding;
  gravity?: boolean;
  navigation?: "walk" | "fly" | "swim" | "amphibious";
  canClimb?: boolean;
  /** Single player seat. Ground control uses the engine's native vehicle input. */
  rideable?: { readonly seat?: readonly [number,number,number]; readonly passengers?: readonly string[]; readonly control?: boolean };
  spawnable?: boolean;
  /** Bedrock-native instantaneous explosive device, with no mob attributes. */
  bedrockExplosiveDevice?: {
    readonly family: readonly string[];
    readonly collision: { readonly width: number; readonly height: number };
    readonly fuseSeconds: number;
    readonly power: number;
    readonly causesFire: boolean;
    readonly pushable: boolean;
    readonly pushableByPiston: boolean;
  };
  /** Native drops when this entity dies. */
  loot?: import("./loot.mts").LootTableDefinition;
  behaviors?: EntityBehavior[];
  /** Optional Java renderer override. Geometry uses the shared client model. */
  java?: {
    model: "pig" | "geometry" | "layer";
    /** Minecraft ModelLayers constant, or "invisible" for technical marker entities. */
    layer?: string;
    /** Native death experience range and optional countdown to removal or detonation. */
    experience?: readonly [number,number];
    equipmentExperience?:readonly [number,number];
    equipment?:{table:string;drops:Readonly<Record<string,number>>};
    nightDespawn?:boolean;
    wave?:{delay:number;choices:readonly {weight:number;ids:readonly string[];blockedBy:readonly string[];range:number;fallback?:string;helmet?:string;untilDay:boolean;hands?:readonly {weight:number;item?:string;count:number}[]}[]};
    /** Independent weighted rolls. Each outcome changes the listed native attributes together. */
    variants?: readonly (readonly {weight:number; scale?:number; movement?:number; health?:readonly [number,number]; damage?:number}[])[];
    meleeEffect?: {id:string; ticks:number; amplifier:number};
    swoop?: readonly [number,number];
    proximityFuse?: {start:number; stop:number; ticks:number; explosion:import("./item.mts").ExplosionProfile;
      area?:{radius:number; damage:number; block:string}};
    /** Replace on fatal damage or summon companions on a normal death. */
    fatalReplacement?: string;
    /** 受击唤醒和死亡后继可按原实体区分掉落、经验及消失条件。 */
    hurtReplacement?: string;
    successorProfiles?: readonly {from:string; lootTable?:string; experience?:number; lifetime?:number; despawnAtDay?:boolean}[];
    spawnProtection?: number;
    arrivalSpawns?: readonly string[];
    transitionDelay?: number;
    removeOnDeath?: {id:string;range:number};
    deathSpawns?: readonly string[];
    summonState?: string;
    randomInitialStates?: readonly string[];
    /** Native weighted choice when an action timer expires. */
    randomPhases?: readonly {state:string;weight:number}[];
    swoopState?: string;
    spawnSlowness?: number;
    phaseSummons?: readonly {state:string;period:number;cues:readonly {tick:number;entity:string}[]}[];
    phaseRoar?: {state:string;next:string;duration:number;attackAt:number;radius:number;damage:number;knockback:number;excluded:readonly string[]};
    summons?: readonly {entity:string; weight:number; count:number; cooldown:number; cast:number; delay:number;
      interval:number; min:number; max:number; cap:number; capRadius:number; size:number; lifetime?:number;
      shape:"line"|"circle"; target:boolean;
      followUp?: readonly {count:number;size:number;lifetime:number;delay:number;interval:number;shape:"line"|"circle";target:boolean}[]}[];
    fuse?: { ticks: number; explosion: import("./item.mts").ExplosionProfile };
    /** Natural spawn groups in Java biome tags. */
    spawn?: {
      category: "monster" | "creature" | "water_creature" | "ambient";
      groups: readonly { tag: string; weight: number; min: number; max: number; light?: readonly [number, number]; height?: readonly [number, number]; medium?: "land" | "water" | "lava";
        chance?: number; distance?: readonly [number,number]; exposure?: "surface" | "underground";
        density?: {surface?: number; underground?: number}; peaceful?: boolean; excludedFloor?: readonly string[] }[];
    };
    texture?: string;
    /** Roll native attributes when constructing a mob. Saved attributes survive reloads. */
    spawnRanges?: Partial<Record<"health" | "movement" | "attackDamage", readonly [number, number]>>;
  };
}
export type EntityDefinition<Name extends string = string> = SimpleEntity | ActionEntity<Name>;
export function defineEntity<Name extends string>(definition: ActionEntity<Name>): EntityPlan;
export function defineEntity(definition: SimpleEntity): EntityPlan;
export function defineEntity(definition: EntityDefinition): EntityPlan {
  return lowerEntityActions(definition);
}
export function defineEntities(...definitions: EntityDefinition[]): EntityPlan[] {
  return definitions.map(lowerEntityActions);
}
