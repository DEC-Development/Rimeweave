import type { Config } from "../../../project/types.mts";
import type { ContentDefinitions } from "../../../compiler/content.mts";
import type { Files } from "../../../build/artifacts.mts";
import { styleBytes } from "../../../../sdk/ui/container.mts";
import { progressSteps } from "../../../../sdk/ui/layout.mts";
import { uuid } from "../pack.mts";
import { containerScreenLayout, containerSize } from "../../../compiler/ui/container.mts";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { nativeBlockEntities, observableFormsVersion } from "../version.mts";

export function bedrockContainerTitle(namespace: string, blockId: string, title = ""): string {
  const identifier = createHash("sha256").update(namespace + ":" + blockId).digest("hex").slice(0, 16);
  return [...identifier].map(digit => "§" + digit).join("") + "§r" + (title || "\u200b");
}

// Reuse the spacer above the backpack so inventory and hotbar indices stay stable.
export const amountControls = ["1", "1/2", "All", "-", "amount", "+"] as const;
type FormCell = number | (typeof amountControls)[number] | "Refresh";
export function legacyFormCells(block:ContentDefinitions["blocks"][number]): FormCell[] | undefined {
  if(!block.container?.screen)return;
  const {rows,screen}=block.container;
  const cells=Array<FormCell>((rows+6)*9).fill(-1);
  cells.splice(rows*9, amountControls.length, ...amountControls);
  if (block.tickInterval && !screen.render) cells[rows*9 + amountControls.length] = "Refresh";
  for(const slot of screen.slots)cells[Math.floor(slot.y/18)*9+Math.floor(slot.x/18)]=slot.index;
  const start=(rows+1)*9;
  for(let slot=9;slot<36;slot++)cells[start+slot-9]=screen.slots.length+slot;
  for(let slot=0;slot<9;slot++)cells[(rows+5)*9+slot]=screen.slots.length+slot;
  return cells;
}

/** Form buttons are used only for authored grids, never for standard native chests. */
export function usesGridForm(c: Config, block: ContentDefinitions["blocks"][number]) {
  const screen = block.container?.screen;
  if (!screen) return false;
  if (!screen.render) return !nativeBlockEntities(c);
  return screen.bedrockLayout !== "flow" || !observableFormsVersion(c);
}

function displayPlan(c: Config, block: ContentDefinitions["blocks"][number]) {
  if (!block.container?.screen?.render) return {};
  const { live, slots } = containerScreenLayout(block);
  const { primitives, values } = live!;
  const version = observableFormsVersion(c);
  if (usesGridForm(c, block)) return { display: values };
  return {
    display: values,
    live: {
      version, progressSteps, slots,
      pack: uuid("rimeweave:bedrock:" + c.id + ":resource-header"),
      // Flow controls retain declaration order and stable field indices.
      nodes: primitives.map((p, index) => ({
        kind: p.kind, index, style: styleBytes(p), ...(p.kind === "image" ? { texture: p.texture } : {}),
      })).filter(p => p.kind !== "rect"),
    },
  };
}

export function storagePlans(c: Config, content: ContentDefinitions) {
  return content.blocks.flatMap(b => b.container || b.blockEntity ? [{
    block: c.id + ":" + b.id,
    component: c.id + ":rw_storage_" + b.id,
    container: !!b.container,
    size: b.container ? containerSize(b) : 0,
    title: b.container?.title ?? b.displayName ?? b.id,
    formTitle: b.container?.screen ? bedrockContainerTitle(c.id,b.id,b.container.title??b.displayName??b.id) : undefined,
    formCells: usesGridForm(c, b) ? legacyFormCells(b) : undefined,
    ...displayPlan(c, b),
    observe: !!b.events?.onContainerChange,
    initialData: b.blockEntity?.initialData ?? {},
    loot: b.container?.loot ? "rimeweave/" + b.container.loot.id : undefined,
  }] : []);
}

/** Texture paths from the vanilla atlas, augmented with this project's assets. */
export function legacyStorageIcons(c:Config, content:ContentDefinitions) {
  if (!content.blocks.some(b => usesGridForm(c, b))) return {};
  const vanilla=JSON.parse(readFileSync(new URL("../data/vanilla-icons.json",import.meta.url),"utf8")) as Record<string,string>;
  return Object.fromEntries([
    ...Object.entries(vanilla).map(([id,texture])=>["minecraft:"+id,texture]),
    ...[...content.blocks,...content.items].map(definition=>[c.id+":"+definition.id,(("inventoryIcon" in definition && definition.inventoryIcon) || definition.texture).replace(/\.png$/,"")]),
  ]);
}

/** Legacy worlds keep ItemStacks in engine-saved block structures. The rendered block owns all input. */
export function bedrockStorageResources(c: Config, content: ContentDefinitions, files: Files) {
  const live = content.blocks.some(b => b.container?.screen?.render);
  const version = content.blocks.some(b => b.container?.screen?.render && !usesGridForm(c, b))
    ? observableFormsVersion(c) : undefined;
  if (!live && (nativeBlockEntities(c) || !content.blocks.some(b => b.container))) return;
  const path = c.id + "_BP/manifest.json";
  const manifest = JSON.parse(String(files[path]));
  manifest.dependencies ??= [];
  if (!manifest.dependencies.some((dep: { module_name?: string }) => dep.module_name === "@minecraft/server-ui"))
    manifest.dependencies.push({ module_name: "@minecraft/server-ui", version: version ?? (nativeBlockEntities(c) ? "2.0.0" : "1.2.0") });
  files[path] = JSON.stringify(manifest, null, 2);
}
