import { defineBlock } from "@dec-development/rimeweave/block";
import { defineItem } from "@dec-development/rimeweave/item";
import { events, world } from "@dec-development/rimeweave/runtime";

export const frostBlock = defineBlock({
  id: "frost_block",
  displayName: "Frost Block",
  texture: "textures/block/frost",
  destroyTime: 1.5,
  explosionResistance: 3,
  light: 5,
  events: {
    onPlace({ block, previousTypeId }) {
      world.sendMessage(
        `Frost placed at ${block.x}, ${block.y}, ${block.z} over ${previousTypeId}`,
      );
    },
    beforeInteract(event) {
      if (event.block.y < 0) event.cancel();
    },
    onInteract({ player }) {
      world.sendMessage(`${player.name} touched the frost block`);
    },
    beforeBreak(event) {
      if (event.block.y < 0) event.cancel();
    },
  },
});

export const frostWand = defineItem({
  id: "frost_wand",
  displayName: "Frost Wand",
  texture: "textures/item/wand",
  maxStackSize: 1,
  handEquipped: true,
  events: {
    beforeUse(event) {
      if (event.item.count !== 1) event.cancel();
    },
    onUse({ player }) {
      world.sendMessage(`${player.name} activated the wand`);
    },
    onUseOnBlock({ block }) {
      world.sendMessage(`Target: ${block.typeId}`);
    },
    onHitEntity({ target }) {
      world.sendMessage(`Hit ${target.typeId}`);
    },
    onMineBlock({ block }) {
      world.sendMessage(`Mined ${block.typeId}`);
    },
  },
});

events.item.use.before.subscribe((event) => {
  if (event.item.typeId === "minecraft:snowball" && event.item.count > 8) event.cancel();
});
