import type { BlockDefinition } from "../../../sdk/block.mts";
import { layoutHud, resolveHud } from "../../../sdk/ui/layout.mts";
import type { Config } from "../../project/types.mts";
import { validateAnimation } from "./animation.mts";
import { validateHuds } from "./validate.mts";

export const containerAreaWidth = 162;
export function containerSize(block: BlockDefinition): number {
  return block.container!.screen?.slots.length ?? block.container!.rows * 9;
}
export function containerMarker(namespace: string, blockId: string) {
  return "rw_container:" + namespace + ":" + blockId;
}

export function containerScreenLayout(block: BlockDefinition) {
  const storage = block.container!;
  const screen = storage.screen!;
  const slots = [...screen.slots].sort((a, b) => a.index - b.index);
  const decoration = screen.decoration
    ? resolveHud(
        layoutHud({ id: block.id, state: {}, anchor: "center", root: screen.decoration }),
        {},
      ).draw
    : [];
  return {
    slots,
    decoration,
    animation: screen.animation,
    width: containerAreaWidth,
    height: storage.rows * 18,
  };
}

export function validateContainerScreen(c: Config, block: BlockDefinition) {
  const storage = block.container;
  if (!storage?.screen) return;
  const screen = storage.screen;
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
  if (screen.decoration) {
    if (
      screen.decoration.width > containerAreaWidth ||
      screen.decoration.height > storage.rows * 18
    )
      throw Error("Container decoration exceeds the storage area: " + block.id);
    // Decorations are a static component tree using the common UI validation.
    validateHuds(c, [{ id: "container", anchor: "center", state: {}, root: screen.decoration }], {
      staticDecoration: true,
    });
  }
}
