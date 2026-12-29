import { vanillaItems } from "../../../../sdk/vanilla.mts";

const aliases = new Map<string, string>([
  ["minecraft:bricks", vanillaItems.brick_block],
  ["minecraft:cobweb", vanillaItems.web],
  ["minecraft:end_stone_bricks", vanillaItems.end_bricks],
  ["minecraft:magma_block", vanillaItems.magma],
  ["minecraft:powered_rail", vanillaItems.golden_rail],
]);

export const bedrockItemId = (id: string) => aliases.get(id) ?? id;
