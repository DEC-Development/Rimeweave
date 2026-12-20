import type { Action, Program } from "../../../sdk/index.mts";

// A single virtual player. Native commands are printed, never executed.
export function preview(ir: Program, ticks: number) {
  if (!Number.isInteger(ticks) || ticks < 1 || ticks > 100000)
    throw Error("Expected 1–100000 ticks");
  const tags = new Set<string>();
  const lines: string[] = [];
  function run(actions: Action[], tick: number) {
    for (const action of actions) {
      const log = (line: string) => lines.push("[" + tick + "] " + line);
      switch (action.op) {
        case "hud":log("HUD "+action.definition.id+" "+JSON.stringify(action.state));break;
        case "openScreen": log("open screen " + action.id); break;
        case "hideHud":log("hide HUD");break;
        case "playerAnimation":log("play animation "+action.id);break;
        case "stopPlayerAnimation":log("stop animation");break;
        case "message":
          log(action.text);
          break;
        case "give":
          log("give " + action.item + " × " + action.count);
          break;
        case "tag":
          if (action.enabled) tags.add(action.name);
          else tags.delete(action.name);
          log((action.enabled ? "+" : "-") + action.name);
          break;
        case "if":
          if (tags.has(action.name) === action.present) run(action.actions, tick);
          break;
        case "run":
          log("command " + JSON.stringify(action.command));
          break;
      }
    }
  }
  for (let tick = 1; tick <= ticks; tick++) {
    for (const rule of ir.rules) {
      if (rule.event === "useOnBlock") continue;
      if (rule.event === "first" ? tick === 1 : tick % rule.ticks === 0) run(rule.actions, tick);
    }
  }
  return lines;
}
