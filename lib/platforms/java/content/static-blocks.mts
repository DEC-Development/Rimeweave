import type { BlockPlan } from "../../../../sdk/content-plan.mts";

// Stateful and interactive blocks still need their specific native overrides.
export function staticModel(block: BlockPlan) {
  return !!block.model && !block.states && !block.variants && !block.blockEntity &&
    !block.container && !block.craftingTable && !block.redstone && !block.tickInterval &&
    !Object.keys(block.events ?? {}).length;
}

export const catalogPath = (namespace:string) => `rimeweave/${namespace}/blocks.json`;

export function staticBlockCatalog(blocks: readonly BlockPlan[]) {
  return blocks.filter(staticModel).map(b => ({
    id:b.id, hardness:b.destroyTime ?? 1, resistance:b.explosionResistance ?? b.destroyTime ?? 1,
    light:b.light ?? 0, noLoot:b.dropsSelf === false && !b.loot,
    collision:b.collision, selection:b.selection,
  }));
}

// Classpath data is available during native registration, before resource packs load.
export function staticBlockSource(namespace:string,deferred:boolean) {
  const registration=deferred ? `
        java.util.function.Supplier<Block> block = BLOCKS.register(id, () -> new ModelBlock(row));
        items.put(id, ITEMS.register(id, () -> new BlockItem(block.get(), new Item.Properties())));` : `
        var key = ResourceLocation.fromNamespaceAndPath("${namespace}", id);
        Block block = Registry.register(BuiltInRegistries.BLOCK, key, new ModelBlock(row));
        Item item = Registry.register(BuiltInRegistries.ITEM, key, new BlockItem(block, new Item.Properties()));
        items.put(id, () -> item);`;
  return `
  static final class ModelBlock extends Block {
    private final net.minecraft.world.phys.shapes.VoxelShape collision,selection;
    private static Properties props(com.google.gson.JsonObject row) {
      int light = row.get("light").getAsInt();
      Properties p = Properties.of().strength(row.get("hardness").getAsFloat(), row.get("resistance").getAsFloat())
        .lightLevel(state -> light).noOcclusion();
      if (row.get("noLoot").getAsBoolean()) p.noLootTable();
      return p;
    }
    ModelBlock(com.google.gson.JsonObject row) {
      super(props(row));
      selection = shape(row.get("selection"));
      collision = shape(row.get("collision"));
    }
    private static net.minecraft.world.phys.shapes.VoxelShape shape(com.google.gson.JsonElement e) {
      if (e == null) return null;
      if (e.isJsonPrimitive() && !e.getAsBoolean()) return net.minecraft.world.phys.shapes.Shapes.empty();
      var a = e.getAsJsonObject().getAsJsonArray("from");
      var b = e.getAsJsonObject().getAsJsonArray("to");
      return Block.box(a.get(0).getAsDouble(),a.get(1).getAsDouble(),a.get(2).getAsDouble(),
                       b.get(0).getAsDouble(),b.get(1).getAsDouble(),b.get(2).getAsDouble());
    }
    @Override protected net.minecraft.world.phys.shapes.VoxelShape getShape(BlockState s,BlockGetter level,BlockPos p,net.minecraft.world.phys.shapes.CollisionContext ctx) {
      return selection == null ? super.getShape(s,level,p,ctx) : selection;
    }
    @Override protected net.minecraft.world.phys.shapes.VoxelShape getCollisionShape(BlockState s,BlockGetter level,BlockPos p,net.minecraft.world.phys.shapes.CollisionContext ctx) {
      return collision == null ? super.getCollisionShape(s,level,p,ctx) : collision;
    }
  }
  static Map<String,java.util.function.Supplier<Item>> loadModels() {
    Map<String,java.util.function.Supplier<Item>> items = new LinkedHashMap<>();
    try (var in = ContentInit.class.getResourceAsStream("/${catalogPath(namespace)}")) {
      if (in == null) throw new IllegalStateException("Missing ${catalogPath(namespace)}");
      var reader = new java.io.InputStreamReader(in,java.nio.charset.StandardCharsets.UTF_8);
      for (var entry : com.google.gson.JsonParser.parseReader(reader).getAsJsonArray()) {
        var row = entry.getAsJsonObject();
        String id = row.get("id").getAsString();${registration}
      }
    } catch (java.io.IOException e) { throw new java.io.UncheckedIOException(e); }
    return items;
  }
  static final Map<String,java.util.function.Supplier<Item>> MODEL_ITEMS = loadModels();
`;
}
