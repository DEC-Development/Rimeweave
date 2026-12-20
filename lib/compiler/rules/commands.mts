import {
  layoutHud,
  mergeHudState,
  hudGeometrySignature,
  assertHudGeometry,
  resolveHud,
} from "../../../sdk/ui/layout.mts";
import { encodeHud, hideTitle, titlePacket } from "../../../sdk/ui/title-packet.mts";
import type { Program, Action, Target } from "../../../sdk/index.mts";
export function itemUseBindings(ir: Program) {
  const groups = new Map<string, Action[]>();
  for (const rule of ir.rules) {
    if (rule.event !== "useOnBlock") continue;
    if (!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(rule.item)) throw Error("Invalid item: " + rule.item);
    if (!groups.has(rule.item)) groups.set(rule.item, []);
    groups.get(rule.item)!.push(...rule.actions);
  }
  return Array.from(groups, ([item, actions], index) => ({ item, actions, fn: "use_on_block_" + index }));
}

// Lower the same rules to Java and Bedrock command dialects.
export function lower(id: string, ir: Program, target: Target) {
  const forge = target === "forge";
  const java = forge || target === "fabric" || target === "neoforge";
  const files: Record<string, string> = {};
  const prefix = java ? id + ":" : id + "/";
  const groups = new Map<number, Action[]>();
  for (const rule of ir.rules) {
    if (rule.event === "useOnBlock") continue;
    const n = rule.event === "first" ? 0 : rule.ticks;
    if (rule.event !== "first" && (!Number.isInteger(n) || n < 1 || n > 2147483647))
      throw Error("Invalid tick interval: " + n);
    if (!groups.has(n)) groups.set(n, []);
    groups.get(n)!.push(...rule.actions);
  }
  function tag(name: string) {
    if (typeof name !== "string" || !/^[a-z0-9_]{1,64}$/.test(name))
      throw Error("Invalid tag: " + name);
    return id + ".user." + name;
  }
  let branch = 0;
  function emit(a: Action): string {
    switch (a.op) {
      case "openScreen":
        if (!/^[a-z][a-z0-9_]{0,31}$/.test(a.id)) throw Error("Invalid screen ID: " + a.id);
        if (java) return "rimeweave_" + id + "_screen " + a.id;
        if (target === "netease") return "tag @s add " + id + ".screen." + a.id;
        return "scriptevent " + id + ":screen " + a.id;
      case "hud":
      case "hideHud": {
        if (java && !forge) throw Error("Java HUD requires runtime mode");
        let wire = hideTitle(id);
        let frame = "null";
        if (a.op === "hud") {
          const state = mergeHudState(a.definition, a.definition.state, a.state),
            layout = layoutHud(a.definition, state);
          if (a.definition.render)
            assertHudGeometry(layout, hudGeometrySignature(layoutHud(a.definition)));
          wire = encodeHud(id, layout, state);
          if (forge) frame = JSON.stringify(resolveHud(layout, state));
        }
        if (forge) return "rimeweave_" + id + "_hud " + frame;
        return (
          `titleraw @s times 0 ${titlePacket.stayTicks} 0\ntitleraw @s title ` +
          JSON.stringify({ rawtext: [{ text: wire }] })
        );
      }
      case "playerAnimation":
      case "stopPlayerAnimation": {
        if(java&&!forge)throw Error("Java player animation requires runtime mode");
        const name=a.op==="playerAnimation"?a.id:"stop";
        if(!/^[a-z][a-z0-9_]*$/.test(name))throw Error("Invalid player animation ID");
        if(forge)return "rimeweave_"+id+"_animation "+(a.op==="stopPlayerAnimation"?"stop":name);
        const stop=a.op==="stopPlayerAnimation"||a.repeat==="once"?"query.all_animations_finished":"0.0";
        return "playanimation @s animation."+id+".player."+name+" default 0 "+stop+" controller.animation."+id+".player";
      }
      case "message": {
        if (typeof a.text !== "string") throw Error("Expected message string");
        const text = { text: a.text };
        return "tellraw @s " + JSON.stringify(java ? text : { rawtext: [text] });
      }
      case "give":
        if (
          typeof a.item !== "string" ||
          !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(a.item) ||
          !Number.isInteger(a.count) ||
          a.count < 1 ||
          a.count > 64
        )
          throw Error("Invalid item or count: " + a.item);
        return "give @s " + a.item + " " + a.count;
      case "tag":
        return "tag @s " + (a.enabled ? "add " : "remove ") + tag(a.name);
      case "if": {
        const fn = "condition_" + branch++;
        put(fn, a.actions.map(emit));
        return (
          "execute if entity @s[tag=" +
          (a.present ? "" : "!") +
          tag(a.name) +
          "] run function " +
          prefix +
          fn
        );
      }
      case "run": {
        const cmd =
          typeof a.command === "string" ? a.command : a.command?.[java ? "java" : "bedrock"];
        if (typeof cmd !== "string" || !cmd.trim() || /^[\s/#]|[\r\n\0]/.test(cmd))
          throw Error("Expected a single command without leading /");
        return cmd;
      }
      default:
        throw Error("Unknown action");
    }
  }
  function put(name: string, lines: string[]) {
    files[name + ".mcfunction"] = lines.join("\n") + "\n";
  }
  const timers: { interval: number; fn: string }[] = [];
  for (const [ticks, actions] of groups) {
    const name = ticks ? "every_" + ticks : "first_seen";
    const seen = id + ".seen";
    const lines = actions.map(emit);
    if (!ticks) lines.push("tag @s add " + seen);
    put(name, lines);
    const selector = ticks ? "@a" : "@a[tag=!" + seen + "]";
    const dispatch = "dispatch_" + name;
    const commands = ["execute as " + selector + " at @s run function " + prefix + name];
    const interval = ticks || 1;
    if (java && interval > 1)
      commands.push("schedule function " + prefix + dispatch + " " + interval + "t replace");
    put(dispatch, commands);
    timers.push({ interval, fn: prefix + dispatch });
  }
  const uses = itemUseBindings(ir);
  for (const { fn, actions } of uses) put(fn, actions.map(emit));
  return { files, timers, uses };
}
