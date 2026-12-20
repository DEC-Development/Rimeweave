import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Config } from "../../project/types.mts";
import type { HudDefinition, HudNode, HudState } from "../../../sdk/ui/index.mts";
import { layoutHud, materializeHud, validateState } from "../../../sdk/ui/layout.mts";
import { encodeHud } from "../../../sdk/ui/title-packet.mts";
import { screenPlan } from "./screen.mts";
import { validateAnimation } from "./animation.mts";

const anchors = new Set([
  "top_left",
  "top_center",
  "top_right",
  "center_left",
  "center",
  "center_right",
  "bottom_left",
  "bottom_center",
  "bottom_right",
]);
const isColor = (value: unknown) =>
  typeof value === "string" && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(value);
export function validateHuds(c: Config, huds: HudDefinition[], options: { staticDecoration?: boolean } = {}): HudDefinition[] {
  if (
    !options.staticDecoration &&
    huds.some(hud => !hud.screen) &&
    c.mode !== "runtime" &&
    c.targets.some((t) => t === "fabric" || t === "neoforge")
  )
    throw Error("Java HUD requires runtime mode");
  const ids = new Set<string>();
  for (const hud of huds) {
    if (!hud || !/^[a-z][a-z0-9_]{0,31}$/.test(hud.id) || ids.has(hud.id))
      throw Error("Invalid or duplicate HUD id: " + hud?.id);
    ids.add(hud.id);
    if ("read" in hud) {
      if(c.mode!=="runtime") throw Error("definePlayerHud requires runtime mode");
      const interval = (hud as { interval?:number }).interval ?? 2;
      if (!Number.isInteger(interval) || interval<1) throw Error("Invalid HUD interval");
    }
    validateAnimation(hud.animation);
    if (!anchors.has(hud.anchor)) throw Error("Invalid HUD anchor: " + hud.id);
    if (
      hud.offset &&
      (!Array.isArray(hud.offset) ||
        hud.offset.length !== 2 ||
        hud.offset.some((v) => !Number.isInteger(v) || Math.abs(v) > 2048))
    )
      throw Error("Invalid HUD offset");
    if (!hud.state || typeof hud.state !== "object" || Array.isArray(hud.state))
      throw Error("HUD state object required");
    for (const [key, value] of Object.entries(hud.state)) {
      if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(key) || !validateState(value))
        throw Error("Invalid HUD state: " + key);
    }
    const generated=new Set(hud.screen?screenPlan(hud.screen).edges.map(edge=>edge.texture+".png"):[]);
    const limit=hud.screen?512:128;
    let count = 0;
    function binding(value: unknown, types: string[]) {
      if (value && typeof value === "object" && "field" in value) {
        const field = (value as { field: unknown }).field;
        if (
          typeof field !== "string" ||
          !Object.hasOwn(hud.state, field) ||
          !types.includes(typeof hud.state[field])
        )
          throw Error("Invalid HUD binding: " + field);
      } else if (
        !types.includes(typeof value) ||
        (typeof value === "number" && !Number.isFinite(value))
      )
        throw Error("Invalid HUD value");
    }
    function node(n: HudNode) {
      if (
        ++count > limit ||
        !n ||
        ![n.width, n.height].every((v) => Number.isInteger(v) && v > 0 && v <= 2048)
      )
        throw Error("Invalid HUD size or more than "+limit+" nodes");
      if (n.interaction?.kind === "animation") validateAnimation(n.interaction.animation);
      else if (n.interaction && !hud.screen) throw Error("Interactive components require defineScreen: " + hud.id);
      if (n.visible !== undefined) binding(n.visible, ["boolean"]);
      switch (n.kind) {
        case "row":
        case "column":
        case "stack": {
          if (
            !Array.isArray(n.children) ||
            ![n.padding ?? 0, n.gap ?? 0, ...(n.offset ?? [])].every((v) => Number.isInteger(v) && v >= 0)
          )
            throw Error("Invalid HUD layout");
          if (n.background && !isColor(n.background)) throw Error("Invalid HUD background");
          for (const child of n.children) node(child);
          const pad = 2 * (n.padding ?? 0),
            gap = (n.gap ?? 0) * Math.max(0, n.children.length - 1);
          const width =
            n.kind === "row"
              ? n.children.reduce((a, b) => a + b.width, 0) + gap
              : Math.max(0, ...n.children.map((child) => child.width));
          const height =
            n.kind === "column"
              ? n.children.reduce((a, b) => a + b.height, 0) + gap
              : Math.max(0, ...n.children.map((child) => child.height));
          if (width + pad + (n.offset?.[0] ?? 0) > n.width || height + pad + (n.offset?.[1] ?? 0) > n.height)
            throw Error("HUD children overflow: " + hud.id);
          break;
        }
        case "text":
          binding(n.text, ["string", "number"]);
          if (n.color && !isColor(n.color)) throw Error("Invalid HUD text color");
          if (n.align && !["left", "center", "right"].includes(n.align))
            throw Error("Invalid HUD alignment");
          break;
        case "image":
          if (
            !/^textures\/[a-z0-9_./-]+\.png$/.test(n.texture) ||
            n.texture.split("/").includes("..") ||
            (!generated.has(n.texture) && !existsSync(join(c.root, "assets", n.texture)))
          )
            throw Error("Missing HUD texture: " + n.texture);
          break;
        case "rect":
          if (!isColor(n.color)) throw Error("Invalid HUD color");
          break;
        case "progress":
          binding(n.value, ["number"]);
          binding(n.max, ["number"]);
          if (!isColor(n.color) || !isColor(n.background))
            throw Error("Invalid HUD progress color");
          break;
        default:
          throw Error("Unknown HUD component");
      }
    }
    node(materializeHud(hud));
    if (!hud.screen && !options.staticDecoration && c.targets.some((t) => t === "bedrock" || t === "netease"))
      encodeHud(c.id, layoutHud(hud), hud.state);
  }
  return huds;
}
