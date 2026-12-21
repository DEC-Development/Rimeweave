import type { PlayerAnimation } from "./motion.mts";
import type { HudDefinition, ScreenDefinition, HudState, HudPatch } from "./ui/index.mts";
export type { WikiNotes } from "./wiki.mts";
export type Target = "fabric" | "neoforge" | "forge" | "bedrock" | "netease" | "levilamina";
export type Command = string | { java: string; bedrock: string };
export interface Player {
  message(text: string): void;
  showHud<S extends HudState>(definition: HudDefinition<S>, state?: HudPatch<NoInfer<S>>): void;
  hideHud(): void;
  openScreen(screen: ScreenDefinition): void;
  playAnimation(animation: PlayerAnimation): void;
  stopAnimation(): void;
  give(item: string, count?: number): void;
  tag(name: string, enabled?: boolean): void;
  /** Checks the tag once before running the nested actions. */
  whenTagged(name: string, actions: Actions, present?: boolean): void;
  run(command: Command): void;
}
export type Actions = (player: Player) => void;
export interface Rules {
  /** Use a main-hand item on a block. Switching hotbar slots does not fire this rule. */
  onItemUseOnBlock(item: `${string}:${string}`, actions: Actions): void;
  /** Once per player per world, persisted by a namespaced entity tag. */
  firstSeen(actions: Actions): void;
  /** Run for each online player every N game ticks. */
  every(ticks: number, actions: Actions): void;
}
function record<T>(callback: (ctx: T) => void, context: T) {
  const result = callback(context);
  if (result !== undefined) throw new Error("Rule callbacks must be synchronous and return void");
}

function actions(callback: Actions): Action[] {
  const list: Action[] = [];
  record<Player>(callback, {
    showHud(definition, state = {}) {
      list.push({
        op: "hud",
        definition: definition as unknown as HudDefinition,
        state: state as HudState,
      });
    },
    openScreen(definition) {
      if (!definition.screen) throw Error("Expected a screen defined with defineScreen");
      list.push({ op: "openScreen", id: definition.id });
    },
    hideHud() {
      list.push({ op: "hideHud" });
    },
    playAnimation(animation) {
      list.push({op:"playerAnimation",id:animation.id,repeat:animation.clip.repeat});
    },
    stopAnimation() {
      list.push({op:"stopPlayerAnimation"});
    },
    message(text) {
      list.push({ op: "message", text });
    },
    give(item, count = 1) {
      list.push({ op: "give", item, count });
    },
    run(command) {
      list.push({ op: "run", command });
    },
    tag(name, enabled = true) {
      list.push({ op: "tag", name, enabled });
    },
    whenTagged(name, callback, present = true) {
      list.push({ op: "if", name, present, actions: actions(callback) });
    },
  });
  return list;
}

export type Feature = (rules: Rules) => void;
export function defineFeature(setup: Feature): Feature {
  return setup;
}

export function defineMod(...features: Feature[]): Program {
  const rules: Rule[] = [];
  const api: Rules = {
    onItemUseOnBlock(item, callback) {
      rules.push({ event: "useOnBlock", item, actions: actions(callback) });
    },
    firstSeen(callback) {
      rules.push({ event: "first", actions: actions(callback) });
    },
    every(ticks, callback) {
      rules.push({ event: "interval", ticks, actions: actions(callback) });
    },
  };
  for (const feature of features) record(feature, api);
  return { schema: 1, rules };
}

export type Action =
  | { op: "hud"; definition: HudDefinition; state: HudState }
  | { op: "hideHud" }
  | { op: "openScreen"; id: string }
  | { op: "playerAnimation"; id:string; repeat:"once"|"loop"|"hold" }
  | { op: "stopPlayerAnimation" }
  | { op: "message"; text: string }
  | { op: "give"; item: string; count: number }
  | { op: "run"; command: Command }
  | { op: "tag"; name: string; enabled: boolean }
  | { op: "if"; name: string; present: boolean; actions: Action[] };
export type Rule = ({ event: "first" } | { event: "interval"; ticks: number } | { event: "useOnBlock"; item: string }) & {
  actions: Action[];
};
export interface Program {
  schema: 1;
  rules: Rule[];
}
