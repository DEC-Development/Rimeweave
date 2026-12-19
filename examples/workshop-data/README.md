# Winter Workshop

[Recipes and blocks](src/main.mts) · [Tools](src/tools.mts) · [Ranged weapons](src/ranged-weapons.mts) · [Status effects](src/status.mts)

```powershell
node lib/cli.mts build --project examples/workshop-data
```

Eat Frost Berries to gain Frost Haste for 200 ticks, stacking to level 3.
Frost Stride increases movement speed while enchanted boots are equipped.

- Fabric and NeoForge use their native effect registry and Minecraft 1.21.1
  enchantment data. Hold boots and use `/enchant @s winter_workshop_data:frost_stride 2`
  before equipping them.
- NetEase uses its native custom effect/enchantment registries and Python
  ModSDK attribute modifiers (3.8+). The native enchant command can apply Frost
  Stride.
- International Bedrock uses the generated Script API runtime. Equip a pair of
  nonstackable boots and run `/scriptevent winter_workshop_data:enchant frost_stride 2 feet`
  as the player. Level zero removes the managed enchantment.

NetEase food effect durations use whole seconds. Arbitrary TypeScript status
callbacks and custom computed attributes require the runtime example.
