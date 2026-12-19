import type { BlockPlan } from "../../../sdk/content-plan.mts";

import { screenHud, screenValues } from "../../../sdk/ui/container.mts";
import { layoutHud, resolveHud } from "../../../sdk/ui/layout.mts";
import type { Config } from "../../project/types.mts";
import { validateAnimation } from "./animation.mts";
import { validateHuds } from "./validate.mts";

export const containerAreaWidth = 162;
export function containerSize(block: BlockPlan): number {
  return block.container!.screen?.slots.length ?? block.container!.rows * 9;
}
/** Vanilla desktop chest metrics in logical pixels. */
export function containerFrame(rows: number) {
  const height = 112 + rows * 18;
  return {
    width: 176, height,
    title: { x: 7, y: 11 },
    storage: { x: 7, y: 21 },
    inventoryTitle: { x: 7, y: height - 90 },
    inventory: { x: 7, y: height - 80 },
    hotbar: { x: 7, y: height - 23 },
  };
}

export function isStandardContainerScreen(block: BlockPlan): boolean {
  const storage = block.container;
  if (!storage?.screen) return true;
  const { slots, decoration, animation } = storage.screen;
  return !storage.screen.render && !decoration && !animation && slots.length === storage.rows * 9 && slots.every(
    slot => slot.x === (slot.index % 9) * 18 && slot.y === Math.floor(slot.index / 9) * 18,
  );
}
export function containerMarker(namespace: string, blockId: string) {
  return "rw_container:" + namespace + ":" + blockId;
}

export function containerScreenLayout(block: BlockPlan) {
  const storage = block.container!;
  const screen = storage.screen!;
  const slots = [...screen.slots].sort((a, b) => a.index - b.index);
  const hud = screenHud(screen);
  const layout = screen.decoration || screen.render ? layoutHud(hud) : undefined;
  const decoration = layout ? resolveHud(layout, hud.state).draw : [];
  return {
    slots,
    decoration,
    live: layout && screen.render ? { primitives: layout.primitives, values: screenValues(layout, hud.state) } : undefined,
    animation: screen.animation,
    width: containerAreaWidth,
    height: storage.rows * 18,
  };
}

export function validateContainerScreen(c: Config, block: BlockPlan) {
  const storage = block.container;
  if (!storage?.screen) return;
  const screen = storage.screen;
  if (screen.bedrockLayout !== undefined && !["grid", "flow"].includes(screen.bedrockLayout))
    throw Error("Invalid Bedrock container layout: " + block.id);
  if (c.targets.includes("bedrock") && storage.rows !== 3 && storage.rows !== 6)
    throw Error("Native Bedrock container screens require 3 or 6 rows: " + block.id);
  if (
    !Array.isArray(screen.slots) ||
    screen.slots.length < 1 ||
    screen.slots.length > storage.rows * 9
  )
    throw Error("Invalid native container slot count: " + block.id);
  if (c.targets.includes("bedrock") && storage.rows === 6 && screen.slots.length <= 27)
    throw Error("A large Bedrock chest screen needs more than 27 native slots: " + block.id);
  const seen = new Set<number>();
  for (const slot of screen.slots) {
    if (
      !Number.isInteger(slot.index) ||
      slot.index < 0 ||
      slot.index >= screen.slots.length ||
      seen.has(slot.index) ||
      !Number.isInteger(slot.x) ||
      !Number.isInteger(slot.y) ||
      slot.x < 0 ||
      slot.y < 0 ||
      slot.x + 18 > containerAreaWidth ||
      slot.y + 18 > storage.rows * 18
    )
      throw Error("Invalid container slot placement: " + block.id);
    seen.add(slot.index);
  }
  for (let i = 0; i < screen.slots.length; i++)
    for (let j = i + 1; j < screen.slots.length; j++) {
      const a = screen.slots[i],
        b = screen.slots[j];
      if (Math.abs(a.x - b.x) < 18 && Math.abs(a.y - b.y) < 18)
        throw Error("Overlapping container slots: " + block.id);
    }
  validateAnimation(screen.animation);
  if (screen.render || screen.state) {
    if (screen.decoration || !screen.render || !screen.state || !Object.keys(screen.state).length || c.mode !== "runtime")
      throw Error("A live container requires state and render in runtime mode, without decoration: " + block.id);
    const defaults = block.blockEntity?.initialData;
    if (!defaults || Object.hasOwn(defaults, "rw_screen_values"))
      throw Error("A live container needs block data and reserves rw_screen_values: " + block.id);
    for (const [key, value] of Object.entries(screen.state))
      if (defaults[key] !== value)
        throw Error("Container state must match the block data default: " + block.id + "." + key);
  }
  if (screen.decoration || screen.render) {
    const hud = screenHud(screen);
    validateHuds(c, [hud], { staticDecoration: true });
    const layout = layoutHud(hud);
    if (layout.width > containerAreaWidth || layout.height > storage.rows * 18)
      throw Error("Container decoration exceeds the storage area: " + block.id);
    if (screen.render) screenValues(layout, hud.state);
  }
}
