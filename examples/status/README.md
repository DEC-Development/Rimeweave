# Status and attributes

`src/main.mts` demonstrates typed status callbacks, a persistent custom Focus
attribute, and an enchantment that grants stacks of Winter Haste on melee hits.

```powershell
node lib/cli.mts build --project examples/status
```

Give yourself `status_demo:frost_rune` and use it repeatedly to stack Winter Haste.
Use `status_demo:frost_blade` to apply Frost Edge II to that sword, then attack an
entity to gain two stacks. The enchantment remains on the actual sword when it is
transferred. Focus bonuses are removed when the effect expires or the sword is
unequipped.

Fabric, NeoForge, and international Bedrock support the TypeScript runtime.
Java additionally registers the effect and enchantment with the game. International
Bedrock stores managed enchantments in item dynamic properties and displays them
through lore. Its stable Script API permits writing movement speed and reading
maximum health. Custom attributes such as Focus are stored and calculated by
Rimeweave.

See [the Workshop status module](../workshop-data/src/status.mts) for the declarative four-platform approach.
