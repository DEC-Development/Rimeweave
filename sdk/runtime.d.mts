export interface Entity {
  readonly id: string;
  readonly typeId: string;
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
};
export declare const system: {
  runInterval(callback: () => void, ticks: number): number;
  clearRun(handle: number): void;
};
