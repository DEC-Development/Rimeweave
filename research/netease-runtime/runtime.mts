export interface Player {
  id: string;
  name: string;
  sendMessage(message: string): void;
  runCommand(command: string): void;
}
interface NativeHost {
  getPlayers(): Player[];
  sendMessage(message: string): void;
  runInterval(callback: () => void, ticks: number): void;
}
declare const __rime_host: NativeHost;
export const world = {
  getPlayers(): Player[] {
    return __rime_host.getPlayers();
  },
  sendMessage(message: string): void {
    __rime_host.sendMessage(message);
  },
};
export const system = {
  runInterval(callback: () => void, ticks: number): void {
    __rime_host.runInterval(callback, ticks);
  },
};
