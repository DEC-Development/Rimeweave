/** Native API family and toolchain used by the built-in Java 1.21.1 backends. */
export const java1211 = {
  minecraft: "1.21.1",
  java: 21,
  packFormat: 48,
  fabric: { loom: "1.10.5", loader: "0.16.14", api: "0.116.12+1.21.1" },
  neoforge: { plugin: "1.0.11", version: "21.1.172", range: "[21.1,21.2)", loaderRange: "[4,)" },
  forge: { version: "52.1.22", range: "[52.1.22,53)", loaderRange: "[52,)", gradle: "9.3.1" },
  loaders: {
    fabric: [
      "https://maven.fabricmc.net/net/fabricmc/fabric-loader/0.16.14/fabric-loader-0.16.14.jar",
      "9ed7b7f4197153ad97d71b4b9cd9148989e8f0c600934b035ce45f3ef003efc0",
    ],
    neoforge: [
      "https://maven.neoforged.net/releases/net/neoforged/fancymodloader/loader/4.0.42/loader-4.0.42.jar",
      "182fcee7ed6e2be4c815bd08d2c766d355c58ab1e227b6ffd84ed26a0f71b6d6",
    ],
  },
} as const;

/** Item stand-ins for Fabric 1.21.1 recipe and loot resources. */
export const fabric1211ItemFallbacks: Readonly<Record<string, string | undefined>> = {
  "minecraft:copper_nugget": "minecraft:copper_ingot",
  "minecraft:copper_sword": "minecraft:stone_sword",
  "minecraft:copper_helmet": "minecraft:chainmail_helmet",
  "minecraft:copper_chestplate": "minecraft:chainmail_chestplate",
  "minecraft:copper_leggings": "minecraft:chainmail_leggings",
  "minecraft:copper_boots": "minecraft:chainmail_boots",
};
