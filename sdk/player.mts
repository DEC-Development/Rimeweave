import type { PlayerAnimation } from "./motion.mts";
import type { EquipmentSlot, ItemSnapshot } from "./item.mts";
<<<<<<< HEAD
import type { InventoryStack, Vector3 } from "./game.mts";
=======
import type { StackInput } from "./game.mts";
>>>>>>> 6d26414 (Update entity, item and loot declarations, runtimes and examples)

export type PlayerEquipmentSlot = EquipmentSlot | "mainhand";
export type GameMode = "survival" | "creative" | "adventure" | "spectator";

/** Server-observed movement and posture. */
export interface PlayerMovement {
  /** Local movement intent while riding. Positive axes mean forward and right. */
  readonly input?: { readonly forward: number; readonly right: number };
  readonly sneaking: boolean;
  readonly sprinting: boolean;
  readonly swimming: boolean;
  readonly onGround: boolean;
}

export interface PlayerExperience {
  readonly level: number;
  /** Points earned towards the next level. */
  readonly points: number;
  readonly nextLevelPoints: number;
}

export interface PlayerEquipment {
  damage(slot: PlayerEquipmentSlot, amount: number): boolean;
  get(slot: PlayerEquipmentSlot): ItemSnapshot | undefined;
  /** Replaces the slot with a newly created stack, or clears it. */
  set(slot: PlayerEquipmentSlot, stack?: StackInput): boolean;
  /** Exchanges the actual native stacks without losing enchantments or custom data. */
  swap(slot: PlayerEquipmentSlot, inventorySlot: number): boolean;
}

export interface TitleOptions {
  subtitle?: string;
  fadeInTicks?: number;
  stayTicks?: number;
  fadeOutTicks?: number;
}

export interface PlayerAccess {
  /** Roll a table registered by defineLootTable in this project. */
  giveLoot(table: import("./loot.mts").LootTableDefinition): void;
  reduceCooldown(category:string,ticks:number):void;
  readonly equipment: PlayerEquipment;
  selectedSlot: number;
  gameMode: GameMode;
  /** Fabric: nearest feet position in the box that fits the current pose, without requiring ground. */
  findFreePosition?(target: Vector3, min: Vector3, max: Vector3, sizeRatio?: number): Vector3 | undefined;
  /** Fabric transient multiplier. Set to one to remove this project's modifier. */
  setScaleFactor?(factor: number): void;
  readonly scale?: number;
  readonly movement: PlayerMovement;
  readonly experience: PlayerExperience;
  addExperience(points: number): void;
  addLevels(levels: number): void;
  actionBar(text: string): void;
  playAnimation(animation: PlayerAnimation): void;
  stopAnimation(): void;
  title(text: string, options?: TitleOptions): void;
}
