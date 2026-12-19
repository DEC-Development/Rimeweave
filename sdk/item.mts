import type { BlockSnapshot, PlayerSnapshot, EventListener, CancelableEvent } from "./events.mts";
import type { EffectDefinition } from "./effects.mts";

export interface ItemDurability {
  readonly max: number;
  readonly remaining: number;
}
export interface ItemSnapshot {
  readonly typeId: string;
  readonly count: number;
  readonly durability?: ItemDurability;
}
export interface ItemUseEvent {
  readonly item: ItemSnapshot;
  readonly player: PlayerSnapshot;
}
export interface ItemUseOnBlockEvent extends ItemUseEvent {
  readonly block: BlockSnapshot;
}
export interface ItemHitEntityEvent extends ItemUseEvent {
  readonly target: { readonly id: string; readonly typeId: string };
}
export type EquipmentSlot = "head" | "chest" | "legs" | "feet" | "offhand";
export type ArmorSlot = Exclude<EquipmentSlot, "offhand">;
export type ItemUseAnimation = "none" | "eat" | "drink" | "bow" | "block" | "crossbow";

export interface ItemEquipmentEvent extends ItemUseEvent {
  readonly slot: EquipmentSlot;
}

/** Native use timing, measured in game ticks. An unspecified duration is instant, or 32 ticks for food. */
export interface ItemUseDefinition {
  readonly durationTicks?: number;
  readonly animation?: ItemUseAnimation;
  readonly cooldownTicks?: number;
}

export interface FoodDefinition {
  readonly nutrition: number;
  readonly saturationModifier?: number;
  readonly alwaysEdible?: boolean;
  /** Vanilla container returned when consumption completes. */
  readonly convertsTo?: `minecraft:${string}`;
  /** Applies a registered status effect upon successful consumption. */
  readonly effects?: readonly { readonly effect: EffectDefinition; readonly durationTicks?: number; readonly stacks?: number; readonly chance?: number }[];
}

export interface ArmorDefinition {
  readonly slot: ArmorSlot;
  readonly protection: number;
  /** Shared humanoid armor UV texture. */
  readonly texture: `textures/${string}`;
  /** Optional custom wearable geometry from the same shared model asset directory. */
  readonly geometry?: ItemModelDefinition["geometry"];
  readonly enchantability?: number;
  readonly toughness?: number;
  readonly knockbackResistance?: number;
}
export interface OffhandDefinition {
  readonly slot: "offhand";
}
export type EquipmentDefinition = ArmorDefinition | OffhandDefinition;

/** Shared cuboid geometry exported from Blockbench in Bedrock geometry format. */
export interface ItemModelDefinition {
  readonly geometry: `models/${string}.geo.json`;
  readonly texture?: `textures/${string}`;
}

export type ItemId = `${string}:${string}`;
export type ToolKind = "pickaxe" | "axe" | "shovel" | "hoe" | "sword";
export type ToolTier = "wood" | "stone" | "iron" | "diamond" | "gold" | "netherite";

/** Native mining category, harvesting tier, and speed on effective blocks. */
export interface ToolDefinition {
  readonly kind: ToolKind;
  readonly tier?: ToolTier;
  readonly miningSpeed?: number;
  readonly enchantability?: number;
}
/** Base melee damage in health points, including the player's base attack. */
export interface WeaponDefinition {
  readonly attackDamage: number;
}
/** Durability spent on successful attacks and block breaks before Unbreaking. */
export interface ItemWearDefinition {
  readonly onHit?: number;
  readonly onMine?: number;
}
/** Material repair at an anvil (one ingredient restores a quarter of max durability). */
export interface ItemRepairDefinition {
  readonly items: readonly ItemId[];
}
export type DurabilityCause = "attack" | "mine" | "shoot" | "script" | "repair";
export interface ItemDurabilityEvent extends ItemUseEvent {
  readonly previousRemaining: number;
  readonly remaining: number;
  readonly maxDurability: number;
  readonly cause: DurabilityCause;
}
export type ItemHand = "mainhand" | "offhand";
export interface ItemAPI {
  getHeld(player: Pick<PlayerSnapshot, "id"> | string, hand?: ItemHand): ItemSnapshot | undefined;
  /** Applies native-style wear and returns the durability actually spent. */
  damageHeld(player: Pick<PlayerSnapshot, "id"> | string, amount: number, hand?: ItemHand): number;
  /** Restores durability on the held custom item and returns the amount restored. */
  repairHeld(player: Pick<PlayerSnapshot, "id"> | string, amount: number, hand?: ItemHand): number;
}

export interface ItemChargeEvent extends ItemUseEvent {
  /** Elapsed charge time and normalized fraction of full charge. */
  readonly chargedTicks: number;
  readonly charge: number;
}
export interface RangedWeaponDefinition {
  readonly kind: "bow" | "crossbow";
  /** ID of a locally registered ammunition item with a projectile. */
  readonly ammunition: string;
  readonly chargeTicks?: number;
}
export interface ThrowableDefinition {
  readonly chargeTicks?: number;
}
export interface ProjectileEntitySnapshot {
  readonly id: string;
  readonly typeId: string;
}
export interface ProjectileEvent {
  readonly projectile: ProjectileEntitySnapshot;
  readonly source?: ProjectileEntitySnapshot;
  readonly location: {
    readonly dimensionId: string;
    readonly x: number;
    readonly y: number;
    readonly z: number;
  };
}
export interface ProjectileCallbacks {
  readonly onLaunch?: EventListener<ProjectileEvent>;
  readonly onHitEntity?: EventListener<
    ProjectileEvent & { readonly target: ProjectileEntitySnapshot }
  >;
  readonly onHitBlock?: EventListener<ProjectileEvent & { readonly block: BlockSnapshot }>;
}
/** A registered physical projectile, reusable by ammunition and throwable items. */
export interface ProjectileDefinition {
  readonly id: string;
  readonly texture: `textures/${string}`;
  readonly damage: number;
  /** Full-power launch speed in blocks per tick. */
  readonly speed?: number;
  /** Downward acceleration per tick. */
  readonly gravity?: number;
  readonly events?: ProjectileCallbacks;
}
export function defineProjectile<const Id extends string>(
  definition: ProjectileDefinition & { readonly id: Id },
) {
  return definition;
}

export interface ItemCallbacks {
  readonly onChargeStart?: EventListener<ItemChargeEvent>;
  readonly onChargeRelease?: EventListener<ItemChargeEvent>;

  readonly beforeUse?: EventListener<ItemUseEvent & CancelableEvent>;
  readonly onUse?: EventListener<ItemUseEvent>;
  readonly onUseComplete?: EventListener<ItemUseEvent>;
  readonly onConsume?: EventListener<ItemUseEvent>;
  readonly onEquip?: EventListener<ItemEquipmentEvent>;
  readonly onUnequip?: EventListener<ItemEquipmentEvent>;
  readonly onUseOnBlock?: EventListener<ItemUseOnBlockEvent>;
  readonly onHitEntity?: EventListener<ItemHitEntityEvent>;
  readonly beforeMine?: EventListener<ItemUseOnBlockEvent & CancelableEvent>;
  readonly onMineBlock?: EventListener<ItemUseOnBlockEvent>;
  readonly onDurabilityChange?: EventListener<ItemDurabilityEvent>;
  readonly onBreak?: EventListener<ItemDurabilityEvent>;
  readonly onRepair?: EventListener<ItemDurabilityEvent>;
}

/** Registered inventory item, with optional game-backed use and combat hooks. */
export interface ItemDefinition {
  readonly id: string;
  readonly displayName?: string;
  readonly texture: `textures/${string}`;
  readonly maxStackSize?: number;
  readonly durability?: number;
  readonly tool?: ToolDefinition;
  readonly weapon?: WeaponDefinition;
  /** Ranged weapons consume the declared ammunition; crossbows charge before firing. */
  readonly ranged?: RangedWeaponDefinition;
  /** ID of a registered projectile fired when this item is used as ammunition or thrown. */
  readonly projectile?: string;
  readonly throwable?: ThrowableDefinition;
  readonly wear?: ItemWearDefinition;
  readonly repair?: ItemRepairDefinition;
  readonly handEquipped?: boolean;
  /** Permits placing this item in the offhand on editions that restrict it. */
  readonly allowOffhand?: boolean;
  readonly use?: ItemUseDefinition;
  readonly food?: FoodDefinition;
  readonly equipment?: EquipmentDefinition;
  readonly model?: ItemModelDefinition;
  readonly events?: ItemCallbacks;
}

export function defineItem<const Id extends string>(
  definition: ItemDefinition & { readonly id: Id },
) {
  return definition;
}
