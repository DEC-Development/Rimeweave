import type { Config } from "../../../project/types.mts";
import type { ContentDefinitions } from "../../../compiler/content.mts";
import type { RecipeIngredient } from "../../../../sdk/recipe.mts";
import { qualifyItem } from "../../../compiler/recipes/validate.mts";
import { containerSize } from "../../../compiler/ui/container.mts";

export function javaBlockDataSource(namespace:string){return `package rimeweave.mod_${namespace};\npublic interface RWBlockData {net.minecraft.nbt.CompoundTag rwData();}`;}

export function javaStationSource(c: Config, content: ContentDefinitions) {
  if (!content.blocks.some((b) => b.craftingTable)) return "";
  const item = (id: string) =>
    `BuiltInRegistries.ITEM.get(ResourceLocation.parse(${JSON.stringify(qualifyItem(c.id, id))}))`;
  const ingredient = (i: RecipeIngredient) =>
    typeof i === "string"
      ? `Ingredient.of(${item(i)})`
      : `Ingredient.of(TagKey.create(net.minecraft.core.registries.Registries.ITEM,ResourceLocation.parse(${JSON.stringify(i.tag)})))`;
  const cases = content.blocks
    .filter((b) => b.craftingTable)
    .map((b) => {
      const recipes = (content.recipes ?? [])
        .filter((r) => (r.kind === "shaped" || r.kind === "shapeless") && r.station === b.id)
        .map((r) => {
          const result = `new ItemStack(${item(r.result.item)},${r.result.count ?? 1})`;
          if (r.kind === "shaped")
            return `new ShapedRecipe("",CraftingBookCategory.MISC,ShapedRecipePattern.of(Map.ofEntries(${Object.entries(
              r.key,
            )
              .map(([k, v]) => `Map.entry(${JSON.stringify(k)}.charAt(0),${ingredient(v)})`)
              .join(
                ",",
              )}),List.of(${r.pattern.map((row) => JSON.stringify(row)).join(",")})),${result})`;
          if (r.kind === "shapeless")
            return `new ShapelessRecipe("",CraftingBookCategory.MISC,${result},NonNullList.of(Ingredient.EMPTY,${r.ingredients.map(ingredient).join(",")}))`;
          throw Error("Invalid station recipe");
        });
      return `case "${c.id}:${b.id}" -> List.of(${recipes.join(",")});`;
    });
  return `
  static final class RWStationMenu extends CraftingMenu {
    final ContainerLevelAccess stationAccess;final Player owner;final Block station;final List<CraftingRecipe> recipes;final CraftingContainer grid;final ResultContainer output;
    CraftingRecipe match;boolean crafting;
    RWStationMenu(int id,Inventory inv,ContainerLevelAccess access,Block station){
      super(id,inv,access);this.stationAccess=access;this.owner=inv.player;this.station=station;
      this.recipes=switch(BuiltInRegistries.BLOCK.getKey(station).toString()){${cases.join("")}default -> List.of();};
      grid=(CraftingContainer)getSlot(1).container;output=(ResultContainer)getSlot(0).container;
      Slot result=new ResultSlot(owner,grid,output,0,124,35){
        @Override public void onTake(Player player,ItemStack taken){
          CraftingRecipe recipe=match;if(recipe==null)return;
          checkTakeAchievements(taken);
          var positioned=grid.asPositionedCraftInput();var input=positioned.input();
          NonNullList<ItemStack> remaining=recipe.getRemainingItems(input);
          crafting=true;
          try{for(int y=0;y<input.height();y++)for(int x=0;x<input.width();x++){
            int index=x+positioned.left()+(y+positioned.top())*grid.getWidth();
            if(!grid.getItem(index).isEmpty())grid.removeItem(index,1);
            ItemStack rest=remaining.get(x+y*input.width());if(rest.isEmpty())continue;
            ItemStack current=grid.getItem(index);if(current.isEmpty())grid.setItem(index,rest);
            else if(ItemStack.isSameItemSameComponents(current,rest)&&current.getCount()+rest.getCount()<=current.getMaxStackSize()){current.grow(rest.getCount());grid.setChanged();}
            else if(!player.getInventory().add(rest))player.drop(rest,false);
          }}finally{crafting=false;slotsChanged(grid);}
        }
      };result.index=0;slots.set(0,result);
    }
    @Override public void slotsChanged(Container container){
      if(crafting||grid==null)return;
      stationAccess.execute((level,pos)->{
        if(!(owner instanceof ServerPlayer player))return;
        var input=grid.asCraftInput();match=recipes.stream().filter(recipe->recipe.matches(input,level)).findFirst().orElse(null);
        ItemStack result=match==null?ItemStack.EMPTY:match.assemble(input,level.registryAccess());
        output.setItem(0,result);setRemoteSlot(0,result);player.connection.send(new net.minecraft.network.protocol.game.ClientboundContainerSetSlotPacket(containerId,incrementStateId(),0,result));
      });
    }
    @Override public void handlePlacement(boolean all,RecipeHolder<?> recipe,ServerPlayer player){}
    @Override public boolean stillValid(Player player){return stillValid(stationAccess,player,station);}
  }`;
}

export function javaStorageSource(c: Config, content: ContentDefinitions, neo: boolean) {
  const fields: string[] = [],
    classes: string[] = [];
  for (const [index, b] of content.blocks.entries()) {
    if (!b.container&&!b.blockEntity) continue;
    const field = "STORAGE_" + index,
      cls = "Storage" + index,
      size = b.container?containerSize(b):0;
    const builder = `BlockEntityType.Builder.<${cls}>of(${cls}::new,BLOCK_${index}${neo ? ".get()" : ""}).build(null)`;
    fields.push(
      neo
        ? `static final Supplier<BlockEntityType<${cls}>> ${field}=BLOCK_ENTITIES.register("${b.id}",()->${builder});`
        : `static final BlockEntityType<${cls}> ${field}=Registry.register(BuiltInRegistries.BLOCK_ENTITY_TYPE,ResourceLocation.parse("${c.id}:${b.id}"),${builder});`,
    );
    const defaults=Object.entries(b.blockEntity?.initialData??{}).map(([key,value])=>`rwData.putString(${JSON.stringify(key)},${JSON.stringify(JSON.stringify(value))});`).join("");
    const dataFields=`CompoundTag rwData=new CompoundTag();public CompoundTag rwData(){return rwData;}`;
    if(!b.container){classes.push(`static final class ${cls} extends BlockEntity implements RWBlockData {
      ${dataFields}
      ${cls}(BlockPos pos,BlockState state){super(${field}${neo?".get()":""},pos,state);${defaults}}
      @Override protected void loadAdditional(CompoundTag tag,HolderLookup.Provider registries){super.loadAdditional(tag,registries);if(tag.contains("rw_data"))rwData=tag.getCompound("rw_data");}
      @Override protected void saveAdditional(CompoundTag tag,HolderLookup.Provider registries){super.saveAdditional(tag,registries);tag.put("rw_data",rwData.copy());}
    }`);continue;}
    const loot=b.container.loot;
    const lootSource=loot?`
      private boolean lootFilled;
      private void ensureLoot(Player player){
        if(lootFilled||!(getLevel() instanceof net.minecraft.server.level.ServerLevel level))return;
        lootFilled=true;
        try{
          var key=net.minecraft.resources.ResourceKey.create(net.minecraft.core.registries.Registries.LOOT_TABLE,ResourceLocation.parse("${c.id}:rimeweave/${loot.id}"));
          var builder=new net.minecraft.world.level.storage.loot.LootParams.Builder(level).withParameter(net.minecraft.world.level.storage.loot.parameters.LootContextParams.ORIGIN,Vec3.atCenterOf(getBlockPos()));
          if(player!=null)builder.withOptionalParameter(net.minecraft.world.level.storage.loot.parameters.LootContextParams.THIS_ENTITY,player).withLuck(player.getLuck());
          level.getServer().reloadableRegistries().getLootTable(key).fill(this,builder.create(net.minecraft.world.level.storage.loot.parameters.LootContextParamSets.CHEST),level.random.nextLong());setChanged();
        }catch(RuntimeException error){items=NonNullList.withSize(${size},ItemStack.EMPTY);lootFilled=false;throw error;}
      }`:"";
    classes.push(
      `static final class ${cls} extends BaseContainerBlockEntity implements RWBlockData {
      ${dataFields}
      NonNullList<ItemStack> items=NonNullList.withSize(${size},ItemStack.EMPTY);
      ${cls}(BlockPos pos,BlockState state){super(${field}${neo ? ".get()" : ""},pos,state);${defaults}}
      ${lootSource}
      @Override public int getContainerSize(){return ${size};}
      @Override protected NonNullList<ItemStack> getItems(){${loot?"ensureLoot(null);":""}return items;}
      @Override protected void setItems(NonNullList<ItemStack> value){items=value;}
      @Override protected Component getDefaultName(){return Component.literal(${JSON.stringify(b.container.title ?? b.displayName ?? b.id)});}
      @Override protected AbstractContainerMenu createMenu(int id,Inventory inv){${loot?"ensureLoot(inv.player);":""}return ${b.container.screen?`ContainerMenus.open(${index},id,inv,this)`:`new ChestMenu(MenuType.GENERIC_9x${b.container.rows},id,inv,this,${b.container.rows})`};}
      @Override protected void loadAdditional(CompoundTag tag,HolderLookup.Provider registries){super.loadAdditional(tag,registries);items=NonNullList.withSize(${size},ItemStack.EMPTY);ContainerHelper.loadAllItems(tag,items,registries);if(tag.contains("rw_data"))rwData=tag.getCompound("rw_data");${loot?'lootFilled=tag.contains("rw_loot_filled")?tag.getBoolean("rw_loot_filled"):items.stream().anyMatch(item->!item.isEmpty());':""}}
      @Override protected void saveAdditional(CompoundTag tag,HolderLookup.Provider registries){super.saveAdditional(tag,registries);ContainerHelper.saveAllItems(tag,items,registries);tag.put("rw_data",rwData.copy());${loot?'tag.putBoolean("rw_loot_filled",lootFilled);':""}}
    }`,
    );
  }
  return { fields, classes };
}
