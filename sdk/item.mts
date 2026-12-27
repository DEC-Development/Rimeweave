import type { StateSchema, StateValues, InstanceFields } from "./object.mts";
import { objectDefinition, type GameObject, type ObjectId, type ObjectOptions, type RequiredOption } from "./object.mts";
import type { Resource, ItemRef, BlockRef, EntityRef, ProjectileRef } from "./resource.mts";
import type { BlockSnapshot, PlayerSnapshot, EventListener, CancelableEvent } from "./events.mts";
import type { EffectDefinition } from "./effects.mts";
import type {
  ActionHost,
  TickScope,
  ScriptData,
  ScriptFields,
  ScriptPlayer,
  ScriptResult,
  ScriptLocation,
} from "./script.mts";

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
  /** Repeat onUse at this interval while the same use is held, after its initial call. */
  readonly repeatTicks?: number;
  readonly animation?: ItemUseAnimation;
  /** Movement multiplier; "default" leaves the native value unspecified. */
  readonly movementModifier?: number | "default";
}

export interface FoodDefinition {
  readonly nutrition: number;
  readonly saturationModifier?: number;
  readonly alwaysEdible?: boolean;
  /** Vanilla container returned when consumption completes. */
  readonly convertsTo?: `minecraft:${string}`;
  /** Applies a registered status effect upon successful consumption. */
  readonly effects?: readonly {
    readonly effect: EffectDefinition;
    readonly durationTicks?: number;
    readonly stacks?: number;
    readonly chance?: number;
  }[];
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
  /** 保留采掘与附魔类别，禁止材料等级自动赋予可消耗的耐久。 */
  readonly unbreakable?: boolean;
  readonly tier?: ToolTier;
  readonly miningSpeed?: number;
  /** Override mining speed for exceptional blocks. */
  readonly effectiveAgainst?: Readonly<Record<ItemId, number>>;
  readonly useEfficiency?: boolean;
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
export interface ItemRepairDefinition<Material = ItemId> {
  readonly items: readonly Material[];
  /** Per-material repair rates, expressed as a fraction of maximum durability. */
  readonly rates?: readonly { readonly items: readonly Material[]; readonly fraction: number }[];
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
  /** Local ammunition item IDs or minecraft:arrow, in preference order. Defaults to vanilla arrows. */
  readonly ammunition?: string | readonly string[];
  readonly chargeTicks?: number;
  /** Enchantment table value on engines supporting native ranged enchantments. */
  readonly enchantability?: number;
  /** Held texture frames, ordered from the beginning to full charge. */
  readonly appearance?: {
    /** A count loads <texture>_pulling_1, _pulling_2, etc. Explicit paths are also supported. */
    readonly pulling: number | readonly `textures/${string}`[];
    /** true loads <texture>_loaded. */
    readonly loaded?: true | `textures/${string}`;
  };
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
    readonly dimensionId: import("./game.mts").DimensionId;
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
export interface ExplosionProfile {
  readonly power: number;
  readonly fire?: boolean;
  readonly breaksBlocks?: boolean;
  readonly mobGriefing?: boolean;
}
/** A registered physical projectile, reusable by ammunition and throwable items. */
export interface ProjectileDefinition extends ProjectileCallbacks {
  readonly wiki?: import("./wiki.mts").WikiNotes;
  readonly id: string;
  readonly texture: `textures/${string}`;
  /** Cuboid geometry rendered in flight. */
  readonly model?: Pick<ItemModelDefinition, "geometry"> & { readonly scale: number };
  /** Registered particle effect emitted at the projectile on each client tick. */
  readonly trailParticle?: `${string}:${string}`;
  readonly damage: number;
  /** Full-power launch speed in blocks per tick. */
  readonly speed?: number;
  /** Downward acceleration per tick. */
  readonly gravity?: number;
  /** Velocity multiplier applied once per game tick, separately in water. */
  readonly inertia?: number;
  readonly liquidInertia?: number;
  readonly lifetimeTicks?: number;
  readonly damageMax?: number;
  /** Apply even for zero damage. Durations are ticks for easy, normal and hard. */
  readonly hitEffect?: {
    readonly id: string;
    readonly duration: readonly [number, number, number];
    readonly amplifier: number;
  };
  readonly impactExperience?: readonly [number, number];
  readonly igniteBlocks?: boolean;
  readonly respectMobGriefing?: boolean;
  readonly impactExplosion?: ExplosionProfile;
  readonly expiryExplosion?: ExplosionProfile;
  /** Ignites a successfully hit entity for this many game ticks. */
  readonly igniteTicks?: number;
  /** Increase damage during flight at a fixed tick interval, up to the given number of stages. */
  readonly damageGrowth?: {
    readonly multiplier: number;
    readonly steps: number;
    readonly intervalTicks?: number;
  };
}
export function defineProjectile<const Id extends string>(
  definition: ProjectileDefinition & { readonly id: Id },
) {
  return definition as typeof definition & Resource<"projectile">;
}

export interface ItemEvents {
  onChargeStart: ItemChargeEvent;
  onChargeRelease: ItemChargeEvent;

  beforeUse: ItemUseEvent & CancelableEvent;
  onUse: ItemUseEvent;
  onUseComplete: ItemUseEvent;
  onConsume: ItemUseEvent;
  onEquip: ItemEquipmentEvent;
  onUnequip: ItemEquipmentEvent;
  onUseOnBlock: ItemUseOnBlockEvent;
  onHitEntity: ItemHitEntityEvent;
  beforeMine: ItemUseOnBlockEvent & CancelableEvent;
  onMineBlock: ItemUseOnBlockEvent;
  onDurabilityChange: ItemDurabilityEvent;
  onBreak: ItemDurabilityEvent;
  onRepair: ItemDurabilityEvent;
}

/** Registered inventory item, with optional game-backed use and combat hooks. */
export interface ItemProperties {
  readonly wiki?: import("./wiki.mts").WikiNotes;
  readonly glint?: boolean;
  /** Bedrock tooltip title color, for example "light_purple". */
  readonly hoverTextColor?: string;
  /** Native Bedrock item tags, including tags consumed by other packs. */
  readonly tags?: readonly string[];
  /** Explicit Bedrock enchantment category and enchantability. */
  readonly enchantable?: { readonly slot: string; readonly value: number };
  readonly fuelTicks?: number;
  readonly compostChance?: number;
  readonly cooldownCategory?: string;
  readonly id: string;
  /** Leave unset for automatic placement. Set false to hide from creative inventory. */
  readonly creative?: import("./creative.mts").CreativePlacement;
  readonly displayName?: string;
  readonly texture: `textures/${string}`;
  readonly maxStackSize?: number;
  /** Local item returned in the Java crafting grid when this ingredient is consumed. */
  readonly craftRemainder?: string;
  /** Bedrock stack separation by auxiliary item data. */
  readonly stackedByData?: boolean;
  /** Native Bedrock placement. Other platforms may implement the equivalent in onUseOnBlock. */
  readonly blockPlacer?: ItemId;
  /** Native Bedrock entity placement; other platforms can use onUseOnBlock. */
  readonly entityPlacer?: { readonly entity: ItemId; readonly useOn?: readonly ItemId[]; readonly dispenseOn?: readonly ItemId[] };
  readonly durability?: number;
  /** Durability damage chance range, in percent. */
  readonly durabilityDamageChance?: { readonly min: number; readonly max: number } | "default";
  readonly canDestroyInCreative?: boolean;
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
}

export interface ScriptItem<D extends ScriptData = {}>
  extends ItemSnapshot, ActionHost, TickScope, ScriptLocation {
  readonly data: ScriptFields<D>;
  damage(amount: number): number;
  repair(amount: number): number;
}
export type ItemScript<D extends ScriptData, Self = ScriptItem<D>> = {
  data?: D;
  cooldown?: number;
  beforeUse?: EventListener<ItemEvents["beforeUse"]>;
  beforeMine?: EventListener<ItemEvents["beforeMine"]>;
} & {
  [K in Exclude<keyof ItemEvents, "beforeUse" | "beforeMine">]?: (
    self: K extends "onUse" | "onUseOnBlock" | "onHitEntity" | "onMineBlock"
      ? Self
      : ItemSnapshot,
    player: ScriptPlayer,
    event: ItemEvents[K],
  ) => ScriptResult;
};
export type ItemDefinition<D extends ScriptData = {}> = ItemProperties & ItemScript<D>;
type ItemInput<Id extends string, D extends ScriptData> = Omit<ItemDefinition<D>, "craftRemainder" | "blockPlacer" | "entityPlacer" | "projectile" | "repair" | "tool"> & {
    readonly id: Id;
    readonly craftRemainder?: Resource<"item">;
    readonly repair?: ItemRepairDefinition<ItemId | ItemRef>;
    readonly blockPlacer?: BlockRef | ItemId;
    readonly entityPlacer?: {
      readonly entity: EntityRef | ItemId;
      readonly useOn?: readonly (BlockRef | ItemId)[];
      readonly dispenseOn?: readonly (BlockRef | ItemId)[];
    };
    readonly tool?: Omit<NonNullable<ItemProperties["tool"]>, "effectiveAgainst"> & {
      readonly effectiveAgainst?: NonNullable<ItemProperties["tool"]>["effectiveAgainst"]
        | readonly (readonly [BlockRef | ItemId, number])[];
    };
    readonly projectile?: ProjectileRef;
  };

export type ItemInstance<
  D extends ScriptData = {},
  S extends StateSchema = {},
  C = {},
> = ScriptItem<D> &
  InstanceFields<S, C> & {
    readonly definition: { readonly blockPlacer?: BlockRef | ItemId };
  };
type ItemDerivations<S extends StateSchema, D extends ScriptData> = Record<
  string,
  (self: {
    readonly state: Readonly<StateValues<S>>;
    readonly data: Readonly<ScriptFields<D>>;
  }) => unknown
>;
type ItemHooks<D extends ScriptData, S extends StateSchema, C> = Omit<
  ItemScript<D, ItemInstance<D, S, C>>,
  "data" | "cooldown"
>;
type ItemOptions<Id extends string, D extends ScriptData, S extends StateSchema, C> = Omit<
  ItemInput<Id, D>,
  keyof ItemScript<D> | "texture"
> &
  ItemHooks<D, NoInfer<S>, NoInfer<C>> & {
    readonly texture?: ItemProperties["texture"];
    readonly data?: D;
    readonly cooldown?: number;
    readonly state?: S;
    readonly computed?: C & ItemDerivations<NoInfer<S>, NoInfer<D>>;
    readonly traits?: readonly ItemHooks<D, NoInfer<S>, NoInfer<C>>[];
  };

export function item<
  const Id extends string,
  D extends ScriptData = {},
  const S extends StateSchema = {},
  C extends ItemDerivations<S, D> = {},
>(
  id: ObjectId<"item", Id>,
  options: ObjectOptions<ItemOptions<Id, D, S, C>> & RequiredOption<ItemProperties, "texture">,
) {
  return objectDefinition("item", id, options) as unknown as ItemOptions<Id, D, S, C> &
    Pick<ItemProperties, "texture"> &
    GameObject<"item", Id>;
}

export function defineItem<const Id extends string, D extends ScriptData = {}>(
  definition: ItemInput<Id, D>,
) {
  return definition as typeof definition & Resource<"item">;
}
