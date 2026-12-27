import { type Compound, type Tag, int, str, obj } from "../../structures/nbt-tags.mts";

export const dyes = ["white", "orange", "magenta", "light_blue", "yellow", "lime", "pink", "gray", "light_gray", "cyan", "purple", "blue", "brown", "green", "red", "black"];

export function itemStack(tag?: Tag, countTag?: Tag): Compound | undefined {
  if (tag?.type !== 10) return;
  const item = tag.value;
  const name = item.Name ?? item.id;
  const count = Number(countTag?.value ?? item.Count?.value ?? item.count?.value ?? 0);
  if (name?.type !== 8 || !name.value || count <= 0) return;
  let id = name.value;
  const damage = Number(item.Damage?.value ?? 0);
  const components: Compound = item.components?.type === 10 ? { ...item.components.value } : {};
  if (id === "minecraft:potion" && damage === 31) {
    components["minecraft:potion_contents"] = obj({ potion: str("minecraft:strength") });
  } else if (id === "minecraft:arrow" && damage === 25) {
    id = "minecraft:tipped_arrow";
    components["minecraft:potion_contents"] = obj({ potion: str("minecraft:strong_harming") });
  } else if (id === "minecraft:emptymap") id = "minecraft:map";
  else if (id === "minecraft:frame") id = "minecraft:item_frame";
  else if (id === "minecraft:banner") id = "minecraft:" + (dyes[15 - damage] ?? "white") + "_banner";
  else if (id === "minecraft:banner_pattern" && damage === 4) id = "minecraft:globe_banner_pattern";
  else if (id === "minecraft:map" && item.tag?.type === 10 && item.tag.value.map_uuid) id = "minecraft:filled_map";
  return { id: str(id), count: int(count), ...(Object.keys(components).length ? { components: obj(components) } : {}) };
}
