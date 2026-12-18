/** Cross-platform entity definition. Names belong to the project namespace. */
export interface EntityDefinition {
  id: string;
  health: number;
  size: { width: number; height: number };
  movement?: number;
  gravity?: boolean;
  spawnable?: boolean;
  behaviors?: EntityBehavior[];
  /** Java 1.21.1 renderer selection. Texture is a Minecraft resource location. */
  java?: { model: "pig"; texture?: string };
  /** Bedrock client asset identifiers; provide the actual assets in native/resource. */
  client?: { texture: string; geometry: string; material?: string; renderController?: string };
}
/** Goals are evaluated by the game in ascending priority order. */
export type EntityBehavior =
  | { kind: "wander"; priority: number; speedMultiplier?: number }
  | { kind: "lookAtPlayer"; priority: number; distance?: number; probability?: number };
export function defineEntity(definition: EntityDefinition): EntityDefinition {
  return definition;
}
export function defineEntities(...definitions: EntityDefinition[]): EntityDefinition[] {
  return definitions;
}
