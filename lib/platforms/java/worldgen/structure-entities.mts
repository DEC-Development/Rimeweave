import { type Compound, type Tag, int, str, obj, list, compound, text } from "../../structures/nbt-tags.mts";
import { itemStack } from "./structure-items.mts";

const villagerTypes = ["plains", "desert", "jungle", "savanna", "snow", "swamp", "taiga"];
const villagerProfessions = ["armorer", "butcher", "cartographer", "cleric", "farmer", "fisherman", "fletcher", "leatherworker", "librarian", "mason", "nitwit", "shepherd", "toolsmith", "weaponsmith"];

export function villager(nbt: Compound): Compound {
  const { definitions, Variant, MarkVariant, SkinID, TradeTier, TradeExperience, TradeTablePath, Offers,
    IsBaby, ChestItems, Attributes, ...result } = nbt;
  const flags = definitions?.type === 9 ? definitions.value.map(tag => tag.value) : [];
  const profession = villagerProfessions.find(value => flags.includes("+" + value)) ?? "none";
  result.VillagerData = obj({
    type: str("minecraft:" + (villagerTypes[Number(SkinID?.value)] ?? "plains")),
    profession: str("minecraft:" + profession),
    level: int(Math.min(5, Math.max(1, Number(TradeTier?.value ?? 0) + 1))),
  });
  result.Xp = int(Number(TradeExperience?.value ?? 0));
  if (IsBaby) result.Age = int(Number(IsBaby.value) ? -24000 : 0);
  if (ChestItems?.type === 9) {
    result.Inventory = list(10, ChestItems.value.flatMap(tag => {
      const stack = itemStack(tag);
      return stack ? [obj(stack)] : [];
    }));
  }
  if (Offers?.type === 10 && Offers.value.Recipes?.type === 9) {
    result.Offers = obj({ Recipes: list(10, Offers.value.Recipes.value.flatMap(tag => {
      const recipe = compound(tag);
      const buy = itemStack(recipe.buyA, recipe.buyCountA);
      const buyB = itemStack(recipe.buyB, recipe.buyCountB);
      const sell = itemStack(recipe.sell);
      if (!buy || !sell) return [];
      return [obj({
        buy: obj(buy), ...(buyB ? { buyB: obj(buyB) } : {}), sell: obj(sell),
        uses: recipe.uses ?? int(0), maxUses: recipe.maxUses ?? int(4),
        rewardExp: recipe.rewardExp ?? { type: 1, value: 1 }, xp: recipe.traderExp ?? int(0),
        priceMultiplier: recipe.priceMultiplierA ?? { type: 5, value: 0 }, demand: recipe.demand ?? int(0),
      })];
    })) });
  }
  return result;
}

export function structureEntity(pos: number[], nbt: Compound): Tag {
  return obj({ pos: list(6, pos.map(value => ({ type: 6, value }))),
    blockPos: list(3, pos.map(value => int(Math.floor(value)))), nbt: obj(nbt) });
}

// Bedrock stores frames in the block layer. Java hangs an entity against the supporting face.
export function itemFrame(pos: number[], source: Compound, data: Compound): Tag {
  const facing = Number(compound(source.states).facing_direction?.value ?? 2);
  const center = pos.map(value => value + 0.5);
  const axis = [1, 1, 2, 2, 0, 0][facing];
  center[axis] += (facing % 2 ? -1 : 1) * 15 / 32;
  const item = itemStack(data.Item);
  return structureEntity(center, {
    id: str(text(source.name) === "minecraft:glow_frame" ? "minecraft:glow_item_frame" : "minecraft:item_frame"),
    Facing: { type: 1, value: facing },
    ItemRotation: { type: 1, value: Math.round(Number(data.ItemRotation?.value ?? 0) / 45) & 7 },
    ItemDropChance: { type: 5, value: Number(data.ItemDropChance?.value ?? 1) },
    ...(item ? { Item: obj(item) } : {}),
  });
}
