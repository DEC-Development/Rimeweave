import { objectDefinition, type GameObject, type ObjectId, type ObjectOptions, type RequiredOption, type StateSchema } from "./object.mts";
import type { EntityComputed, EntityInstance } from "./entity-instance.mts";
import type { Entity } from "./runtime.d.mts";
import type { EntityType } from "./resource.mts";
export type { VisualProperty, EntityVisuals, ViewerVisuals } from "./visual-property.mts";
export { surface } from "./surface.mts";
export type { WalkingOptions } from "./footing.mts";
export type { JointChain, ChainTarget, ChainPose } from "./kinematics.mts";
export { motion, definePlayerAnimation, type PlayerAnimation, type IKTarget, type IKChain, type MotionClip, type MotionCue, type MotionKey, type BoneMotion, type MotionVector } from "./motion.mts";
import { lowerEntityActions, type ActionActor, type ActionEntity, type SimpleEntity } from "./entity-actions.mts";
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
  /** The normal seat and passengers apply until the animal is tamed. */
  rideable?: {
    readonly seat?: readonly [number, number, number];
    readonly passengers?: readonly EntityType[];
    readonly control?: boolean;
    readonly taming?: {
      item: string;
      probability: number;
      babyOnly?: boolean;
      growthTicks: number;
      /** Fraction of juvenile growth supplied by each feed. */
      growthFoods?: Readonly<Record<string, number>>;
      angerTicks?: number;
      seat: readonly [number, number, number];
      bareback?: boolean;
      health: number;
      movement?: number;
      attackDamage?: number;
      saddledTexture: string;
      tameTexture?: string;
      angryTexture?: string;
    };
  };
  spawnable?: boolean;
  /** Native drops when this entity dies. */
  loot?: import("./loot.mts").LootTableDefinition;
  behaviors?: EntityBehavior[];
  appearance?: {
    model: "pig" | "geometry" | "layer";
    layer?: string;
    texture?: string;
    /** Uniform visual scale, independent of collision size. */
    scale?: number;
    flash?: "tnt";
    /** Use the model layer's own pose and movement. */
    animation?: "native";
  };
  /** Native death experience range and optional countdown to removal or detonation. */
  experience?: readonly [number,number];
  equipmentExperience?:readonly [number,number];
  equipment?:{table: import("./loot.mts").LootTableDefinition;drops:Readonly<Record<string,number>>};
  /** Independent weighted rolls. Each outcome changes the listed native attributes together. */
  variants?: readonly (readonly {weight:number; scale?:number; movement?:number; health?:readonly [number,number]; damage?:number}[])[];
  /** Transform instead of taking damage. Delay is measured in game ticks. */
  transform?: { on: "hurt" | "fatalDamage"; into: string; delayTicks?: number };
  fuse?: { ticks: number; explosion: import("./item.mts").ExplosionProfile };
  /** Roll native attributes when constructing a mob. Saved attributes survive reloads. */
  spawnRanges?: Partial<Record<"health" | "movement" | "attackDamage", readonly [number, number]>>;
}
export type EntityDefinition<Name extends string = string> = SimpleEntity | ActionEntity<Name>;
type EntityOptions<
  T extends Pick<EntityProperties, "health" | "size"> & { on?: object },
  S extends StateSchema | undefined,
  C,
> = ObjectOptions<
  Omit<T, "health" | "size"> &
    Partial<Pick<T, "health" | "size">> & {
      readonly state?: S;
      readonly computed?: C & EntityComputed<Entity, NoInfer<S>>;
      readonly traits?: readonly { readonly on?: T["on"] }[];
    }
> &
  RequiredOption<T, "health"> &
  RequiredOption<T, "size">;

export function entity<
  const Id extends string,
  Name extends string,
  const S extends StateSchema | undefined = undefined,
  C extends EntityComputed<ActionActor<NoInfer<Name>>, NoInfer<S>> = {},
>(
  id: ObjectId<"entity", Id>,
  options: EntityOptions<
    ActionEntity<Name, EntityInstance<ActionActor<NoInfer<Name>>, NoInfer<S>, NoInfer<C>>>,
    S,
    C
  >,
): EntityPlan & GameObject<"entity", Id>;
export function entity<
  const Id extends string,
  const S extends StateSchema | undefined = undefined,
  C extends EntityComputed<Entity, NoInfer<S>> = {},
>(
  id: ObjectId<"entity", Id>,
  options: EntityOptions<SimpleEntity<EntityInstance<Entity, NoInfer<S>, NoInfer<C>>>, S, C>,
): EntityPlan & GameObject<"entity", Id>;
export function entity(id: ObjectId<"entity", string>, options: object): EntityPlan {
  return lowerEntityActions(objectDefinition("entity", id, options) as unknown as EntityDefinition);
}

export function defineEntity<Name extends string>(definition: ActionEntity<Name>): EntityPlan & import("./resource.mts").EntityRef;
export function defineEntity(definition: SimpleEntity): EntityPlan & import("./resource.mts").EntityRef;
export function defineEntity(definition: EntityDefinition): EntityPlan {
  return lowerEntityActions(definition);
}
export function defineEntities(...definitions: EntityDefinition[]): EntityPlan[] {
  return definitions.map(definition => lowerEntityActions(definition));
}
