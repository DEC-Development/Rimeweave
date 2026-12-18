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
};
export declare const system: {
  runInterval(callback: () => void, ticks: number): number;
  clearRun(handle: number): void;
};
