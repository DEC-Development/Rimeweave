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
  rideable?: { readonly seat?: readonly [number,number,number]; readonly control?: boolean };
  spawnable?: boolean;
  /** Native drops when this entity dies. */
  loot?: import("./loot.mts").LootTableDefinition;
  behaviors?: EntityBehavior[];
  /** Optional Java renderer override. Geometry uses the shared client model. */
  java?: { model: "pig" | "geometry"; texture?: string };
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
