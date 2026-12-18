export interface Entity {
  readonly id: string;
  readonly typeId: string;
  /** Native server state; undefined for entities without an SDK state machine. */
  readonly state: string | undefined;
  /** Requests a native event. Effects may become visible on the next tick. */
  triggerEvent(event: string): void;
}
export interface EntityLocation {
  x: number;
  y: number;
  z: number;
  dimension: "overworld" | "nether" | "end";
}
/** A player currently connected to the server. */
export interface Player {
  readonly id: string;
  readonly name: string;
  sendMessage(message: string): void;
  runCommand(command: string): void;
}
export declare const world: {
  sendMessage(message: string): void;
  getPlayers(): Player[];
  /** Spawn an entity into a loaded dimension. Platform support varies. */
  spawnEntity(typeId: string, location: EntityLocation): Entity;
  /** Loaded entities of a namespaced type, across loaded dimensions. */
  getEntities(typeId: string): Entity[];
};
export interface EntityController {
  onAttach?(): void;
  onTick?(): void;
  onStateChange?(previous: string | undefined, current: string | undefined): void;
  onEvent?(eventId: string): void;
  /** Also runs when the entity unloads or the binding is disposed. */
  onDetach?(): void;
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
