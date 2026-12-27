export type { ItemType, BlockType, EntityType, ItemRef, BlockRef, EntityRef, ProjectileRef } from "./resource.mts";
import type { GameEventBus } from "./events.mts";
import type { DataStore, Dimension, DimensionId, EntityAccess, Vector3 } from "./game.mts";
export type { Vector3, Rotation, Dimension, DimensionId, EntityQuery, WorldBlock, BlockEntityAccess, EntityRaycastHit, BlockRaycastHit, DamageCause, DamageOptions, EffectOptions, DataStore, DataValue, Inventory, InventoryStack, SlotExchange } from "./game.mts";
export { vec } from "./game.mts";
export type { Sound, SoundOptions } from "./game.mts";
export type {
  BlockDefinition,
  ScriptBlock,
  BlockView,
  ContainerSlotChangeEvent,
} from "./block.mts";
export type {
  ItemDefinition,
  ItemSnapshot,
  ScriptItem,
  ItemUseEvent,
  ItemUseOnBlockEvent,
  ItemHitEntityEvent,
  ItemEquipmentEvent,
  EquipmentSlot,
  ArmorSlot,
  EquipmentDefinition,
  ArmorDefinition,
  FoodDefinition,
  ItemUseDefinition,
  ItemModelDefinition,
  ItemUseAnimation,
  ItemId,
  ToolKind,
  ToolTier,
  ToolDefinition,
  WeaponDefinition,
  ItemWearDefinition,
  ItemRepairDefinition,
  ItemDurability,
  ItemDurabilityEvent,
  DurabilityCause,
  ItemHand,
  ItemAPI,
  ItemChargeEvent,
  RangedWeaponDefinition,
  ThrowableDefinition,
  ProjectileDefinition,
  ProjectileCallbacks,
  ProjectileEvent,
  ProjectileEntitySnapshot,
} from "./item.mts";
import type { ItemAPI } from "./item.mts";
export declare const items: ItemAPI;
import type { ParticleAPI, ParticleManager } from "./particles.mts";
export type {
  ParticleAPI,
  ParticleId,
  ParticleLocation,
  ParticleEffect,
  ParticleDefinition,
  ParticleExpressionContext,
  ParticleExpression,
  ParticleVariables,
} from "./particles.mts";
export declare const particles: ParticleManager;
export type {
  GameEventBus,
  GameEvents,
  EventName,
  EventSignal,
  EventListener,
  Unsubscribe,
  PlayerSnapshot,
  BlockSnapshot,
  BlockBreakEvent,
  CancelableEvent,
  EntitySnapshot,
  EntityDamageEvent,
  EntityDeathEvent,
} from "./events.mts";
export declare const events: GameEventBus;

export type { EntityResources } from "./scope.mts";
export type { EntityModel, ModelHit, ModelPart, ModelCube } from "./entity-model.mts";
export type { MotionSnapshot } from "./spatial.mts";
export interface Entity extends EntityAccess, ScriptActor {
  readonly id: string;
  readonly typeId: string;
  readonly actions?: import("./entity-actions.mts").ActionControl;
  /** Native server state; undefined for entities without an SDK state machine. */
  readonly state: string | undefined;
  /** Requests a native event. Effects may become visible on the next tick. */
  triggerEvent(event: string): void;
}
export interface EntityLocation extends Vector3 {
  dimension: DimensionId;
}
/** A player currently connected to the server. */
export type { PlayerEquipmentSlot, PlayerEquipment, GameMode, PlayerMovement, PlayerExperience, TitleOptions } from "./player.mts";
import type { PlayerAccess } from "./player.mts";
export interface Player extends Entity, PlayerAccess {
  readonly id: string;
  readonly name: string;
  sendMessage(message: string): void;
  runCommand(command: string): void;
}
export declare const world: {
  /** Resolve a registered type for comparisons with a live snapshot. */
  typeId(type: import("./resource.mts").ResourceType): string;
  matchesType(actual: string | import("./resource.mts").ResourceSnapshot | undefined, expected: import("./resource.mts").ResourceType | import("./worldgen.mts").WorldDefinition): boolean;
  matchesTypePrefix(actual: import("./resource.mts").ResourceSnapshot | undefined, prefix: string): boolean;
  isLocalType(typeId: string): boolean;
  readonly data: DataStore;
  getDimension(id: DimensionId): Dimension;
  getEntity(id: string): Entity | undefined;
  sendMessage(message: string): void;
  getPlayers(): Player[];
  getPlayer(id: string): Player | undefined;
  /** Spawn an entity into a loaded dimension. Platform support varies. */
  spawnEntity(typeId: string, location: EntityLocation): Entity;
  /** Spawn a particle effect by its namespaced Bedrock-format identifier. */
  spawnParticle: ParticleAPI["spawn"];
  /** Loaded entities of a namespaced type, across loaded dimensions. */
  getEntities(typeId: string): Entity[];
};
export interface EntityController {
  onAttach?(): void;
  onTick?(): void;
  onStateChange?(previous: string | undefined, current: string | undefined): void;
  onEvent?(eventId: string): void;
  /** Also runs when the entity unloads or the binding is disposed. */
  onDetach?(reason?: "unload" | "dispose"): void;
}
export declare const entities: {
  /** Creates one controller per loaded instance. Returns a function to dispose this binding. */
  bind(typeId: string, factory: (entity: Entity) => EntityController): () => void;
  /** Disposes every binding owned by this script runtime. */
  dispose(): void;
};
export declare const system: {
  runInterval(callback: () => void, ticks: number): number;
  clearRun(handle: number): void;
};

export type { HudAPI, HudDefinition, HudNode, HudState } from "./ui/index.mts";
export declare const hud: import("./ui/index.mts").HudAPI;

export type { CombatAPI, DamageTypeDefinition, DamageCategory, DamageRequest, CriticalHit, DamageResult, BeforeCombatDamage } from "./combat.mts";
export declare const combat: import("./combat.mts").CombatAPI;

export type * from "./attributes.mts";
export type * from "./effects.mts";
export type * from "./enchantments.mts";
export declare const attributes: import("./attributes.mts").AttributeAPI;
export declare const effects: import("./effects.mts").EffectAPI;
export declare const enchantments: import("./enchantments.mts").EnchantmentAPI;
import type { ScriptActor } from "./script.mts";
export { action } from "./script.mts";
export type { ActionHost, ScriptAction, ScriptActionOptions, ScriptActor, ScriptEntity, ScriptPlayer, ScriptLocation, ScriptHit } from "./script.mts";
