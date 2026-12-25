import type { ItemRef, ItemType, BlockType, EntityType, EntityRef } from "./resource.mts";
import type { Entity, EntityLocation } from "./runtime.d.mts";

export interface Vector3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export const vec = {
  of(x: number, y: number, z: number): Vector3 { return { x, y, z }; },
  add(a: Vector3, b: Vector3): Vector3 { return vec.of(a.x + b.x, a.y + b.y, a.z + b.z); },
  subtract(a: Vector3, b: Vector3): Vector3 { return vec.of(a.x - b.x, a.y - b.y, a.z - b.z); },
  scale(a: Vector3, factor: number): Vector3 { return vec.of(a.x * factor, a.y * factor, a.z * factor); },
  length(a: Vector3): number { return Math.hypot(a.x, a.y, a.z); },
  normalize(a: Vector3): Vector3 { const length = vec.length(a); return length ? vec.scale(a, 1 / length) : vec.of(0, 0, 0); },
  distance(a: Vector3, b: Vector3): number { return vec.length(vec.subtract(a, b)); },
  dot(a: Vector3, b: Vector3): number { return a.x*b.x + a.y*b.y + a.z*b.z; },
};

export type DimensionId = "overworld" | "nether" | "end" | `${string}:${string}`;
/** Normalize native names once, at the SDK boundary. */
export function canonicalDimension(id: string): DimensionId {
  switch(id){
    case "minecraft:overworld": case "overworld": return "overworld";
    case "minecraft:nether": case "nether": return "nether";
    case "minecraft:the_end": case "minecraft:end": case "the_end": case "end": return "end";
    default:
      if (/^(?!minecraft:)[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id)) return id as DimensionId;
      throw Error("Unsupported dimension: "+id);
  }
}
export type DataValue = null | boolean | number | string | readonly DataValue[] | { readonly [key: string]: DataValue };
export interface DataStore {
  get<T extends DataValue = DataValue>(key: string): T | undefined;
  set<T extends DataValue>(key: string, value: T): void;
  delete(key: string): void;
}

export interface EntityQuery {
  typeId?: string | EntityRef;
  location?: Vector3;
  radius?: number;
  exclude?: readonly Entity[];
  predicate?: (entity: Entity) => boolean;
}

export interface RaycastHit {
  readonly position: Vector3;
  readonly distance: number;
}
export interface EntityRaycastHit extends RaycastHit { readonly entity: Entity; }
export interface BlockRaycastHit extends RaycastHit { readonly block: WorldBlock; }
export interface WorldBlock {
  readonly typeId: string;
  readonly position: Vector3;
  readonly states: Readonly<Record<string, string | number | boolean>>;
}
export interface BlockEntityAccess {
  readonly typeId: string;
  readonly position: Vector3;
  readonly dimension: Dimension;
  readonly data: DataStore;
  readonly inventory?: Inventory;
}

export type Sound = string;
export interface SoundOptions {
  /** Linear volume multiplier. */
  readonly volume?: number;
  /** Playback pitch multiplier, 1 for the original pitch. */
  readonly pitch?: number;
}

export interface Dimension {
  readonly id: DimensionId;
  getEntities(query?: EntityQuery): Entity[];
  /** Supplying an owner attributes projectile impacts to the shooter. */
  spawnEntity(type: EntityType, position: Vector3, owner?: Pick<Entity,"id">): Entity;
  /** Ticks since sunrise, in the interval [0, 24000). */
  getTimeOfDay?(): number;
  /** Whether precipitation reaches this position. */
  isRainingAt?(position: Vector3): boolean;
  setWeather?(weather: "rain" | "thunder" | "clear"): void;
  /** Break the block with its normal drops, where available. */
  destroyBlock?(position: Vector3): boolean;
  playSound(sound: Sound, position: Vector3, options?: SoundOptions): void;
  getBlock(position: Vector3): WorldBlock | undefined;
  /** Native block storage, including registered custom containers. */
  getInventory(position: Vector3): Inventory | undefined;
  getBlockEntity(position: Vector3): BlockEntityAccess | undefined;
  getRedstonePower(position: Vector3): number;
  setBlock(position: Vector3, block: BlockType | Pick<WorldBlock, "typeId">, states?: Readonly<Record<string,string|number|boolean>>): void;
  raycastBlock(origin: Vector3, direction: Vector3, distance: number): BlockRaycastHit | undefined;
  raycastEntities(origin: Vector3, direction: Vector3, distance: number): EntityRaycastHit[];
}

export type DamageCause = "generic" | "melee" | "projectile" | "magic" | "fire" | "fall" | "explosion";
export interface DamageOptions { source?: Entity; cause?: DamageCause; damageType?: string; }
export interface EffectOptions { duration: number; amplifier?: number; showParticles?: boolean; }
export interface InventoryStack { readonly typeId: string; readonly count: number; }
export type StackInput = InventoryStack | { readonly item: ItemRef; readonly count: number };
export interface InventoryItemSnapshot extends InventoryStack { readonly durability?: import("./item.mts").ItemDurability; }
export interface SlotExchange {
  readonly slot: number;
  readonly consume: ItemType | Pick<InventoryStack, "typeId">;
  readonly count?: number;
  /** A result replaces the consumed stack only when the slot is fully consumed. */
  readonly result?: StackInput;
}
export interface Inventory {
  readonly size: number;
  get(slot: number): InventoryItemSnapshot | undefined;
  set(slot: number, stack?: StackInput): void;
  /** Returns the amount that could not fit. */
  add(stack: StackInput | ItemType, count?: number): number;
  has(item: ItemType | Pick<InventoryStack, "typeId">, count?: number): boolean;
  /** Removes the full amount or leaves all slots unchanged. */
  take(item: ItemType | Pick<InventoryStack, "typeId">, count?: number): boolean;
  /** Validate every input before applying a recipe. A mismatch leaves the inventory intact. */
  exchange(changes: readonly SlotExchange[]): boolean;
  /** Moves the actual native stack, preserving its data, and returns the number moved. */
  transferTo(slot: number, target: Inventory): number;
}

export interface Rotation {
  /** Vertical angle in degrees, -90 upwards and 90 downwards. */
  pitch: number;
  /** Horizontal angle in degrees, normalized to [0, 360). */
  yaw: number;
}

export interface EntityAccess {
  /** Fabric: current collision dimensions and feet positions at the last tick and now. */
  getBody?(): {position:Vector3; previous:Vector3; width:number; height:number; factor:number; animal:boolean};
  /** Fabric: nearest feet position in the box that fits the current pose, without requiring ground. */
  findFreePosition?(target: Vector3, min: Vector3, max: Vector3, sizeRatio?: number): Vector3 | undefined;
  /** Fabric multiplier, transient on players and saved on mobs. Set to one to remove this project's modifier. */
  setScaleFactor?(factor: number): void;
  readonly visuals: import("./visual-property.mts").EntityVisuals;
  readonly model?: import("./entity-model.mts").EntityModel;
  readonly motion: {
    /** Body transform and support sampled together for procedural animation. */
    pose(): { position: Vector3; yaw: number; onGround?: boolean };
    capture(): import("./spatial.mts").MotionSnapshot;
    restore(snapshot: import("./spatial.mts").MotionSnapshot): void;
  };
  rotation: Rotation;
  lookAt(target: Vector3): void;
  readonly tags: readonly string[];
  addTag(tag: string): boolean;
  removeTag(tag: string): boolean;
  readonly position: Vector3;
  readonly dimension: Dimension;
  velocity: Vector3;
  readonly eyePosition: Vector3;
  readonly viewDirection: Vector3;
  readonly isAlive: boolean;
  /** Current AI attack target, if any. */
  readonly attackTarget?: Entity;
  equip(slot: import("./player.mts").PlayerEquipmentSlot, stack: StackInput): boolean;
  explode(profile: import("./item.mts").ExplosionProfile): void;
  readonly isHostile: boolean;
  setState(state:string):void;
  readonly passengers: readonly Entity[];
  readonly vehicle: Entity|undefined;
  ride(vehicle:Entity):boolean;
  dismount():void;
  /** Undefined for entities that have no health component. */
  health: number | undefined;
  readonly maxHealth: number | undefined;
  /** Set base health without removing equipment modifiers. Returns false on hosts that use native component groups. */
  setBaseMaxHealth?(value:number):boolean;
  readonly data: DataStore;
  readonly inventory: Inventory | undefined;
  teleport(location: EntityLocation, rotation?: Rotation | { relativeYaw: number; relativePitch?: number }): void;
  applyImpulse(impulse: Vector3): void;
  damage(amount: number, options?: DamageOptions): boolean;
  addEffect(typeId: string, options: EffectOptions): void;
  removeEffect(typeId: string): void;
  remove(): void;
}
