import type { ScriptPlayer } from "./script.mts";

/** Resolve the main hand once, only when a handler needs it. */
export function blockInteraction(player: ScriptPlayer) {
  let cached: ReturnType<typeof heldItem>;
  let read = false;
  return {
    get item() {
      if (!read) {
        cached = heldItem(player);
        read = true;
      }
      return cached;
    },
  };
}

function heldItem(player: ScriptPlayer) {
  const typeId = player.equipment.get("mainhand")?.typeId;
  if (typeId === undefined) return undefined;

  return {
    typeId,
    is(id: `${string}:${string}`) {
      return typeId === id;
    },
    consume() {
      if (player.gameMode !== "creative") player.inventory?.take({ typeId }, 1);
    },
  } as const;
}

export type BlockInteraction = ReturnType<typeof blockInteraction>;
