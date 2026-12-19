import type { BlockPlan } from "../../../sdk/content-plan.mts";
import type { BlockBox } from "../../../sdk/block.mts";

export const javaBlockPropertySource = `
static final class RWProperty<T extends Comparable<T>> extends net.minecraft.world.level.block.state.properties.Property<T> {
  private final java.util.List<T> values;
  RWProperty(String name,Class<T> type,java.util.List<T> values){super(name,type);this.values=java.util.List.copyOf(values);}
  @Override public java.util.Collection<T> getPossibleValues(){return values;}
  @Override public String getName(T value){return value.toString();}
  @Override public java.util.Optional<T> getValue(String name){return values.stream().filter(value->getName(value).equals(name)).findFirst();}
  @Override public boolean equals(Object obj){return super.equals(obj)&&obj instanceof RWProperty<?> other&&values.equals(other.values);}
  @Override public int generateHashCode(){return 31*super.generateHashCode()+values.hashCode();}
}`;

export function javaBlockSource(block: BlockPlan, clazz: string, index = 0) {
  const states = Object.entries(block.states ?? {});
  const fields = states.map(([name, values], index) => {
    const type =
      typeof values[0] === "boolean"
        ? "Boolean"
        : typeof values[0] === "number"
          ? "Integer"
          : "String";
    return `static final RWProperty<${type}> STATE_${index}=new RWProperty<>("${name}",${type}.class,java.util.List.of(${values.map((value) => JSON.stringify(value)).join(",")}));`;
  });
  const defaults = states
    .map(([, values], index) => `.setValue(STATE_${index},${JSON.stringify(values[0])})`)
    .join("");
  const declarations = states.map((_, index) => `STATE_${index}`).join(",");
  const condition = (when: import("../../../sdk/block.mts").BlockVariant["when"]) =>
    Object.entries(when)
      .map(
        ([key, value]) =>
          `java.util.Objects.equals(state.getValue(STATE_${states.findIndex(([name]) => name === key)}),${JSON.stringify(value)})`,
      )
      .join("&&");
  function overrides<K extends "collision" | "selection" | "light" | "redstone">(
    key: K,
    emit: (value: NonNullable<BlockPlan[K]>) => string,
  ) {
    return [...(block.variants ?? [])]
      .reverse()
      .filter((variant) => variant[key] !== undefined)
      .map(
        (variant) =>
          `if(${condition(variant.when)})return ${emit(variant[key] as NonNullable<BlockPlan[K]>)};`,
      )
      .join("");
  }
  const has = (key: "collision" | "selection" | "light" | "redstone") =>
    block[key] !== undefined || block.variants?.some((variant) => variant[key] !== undefined);
  const boxValue = (box: BlockBox | false) =>
    box === false
      ? "net.minecraft.world.phys.shapes.Shapes.empty()"
      : `Block.box(${[...box.from, ...box.to].join(",")})`;
  const shape = (name: string, key: "collision" | "selection") =>
    `@Override protected net.minecraft.world.phys.shapes.VoxelShape ${name}(BlockState state,BlockGetter level,BlockPos pos,net.minecraft.world.phys.shapes.CollisionContext context){${overrides(key, boxValue)}return ${block[key] === undefined ? `super.${name}(state,level,pos,context)` : boxValue(block[key])};}`;
  return `static final class ${clazz} extends Block ${block.container||block.blockEntity ? "implements EntityBlock" : ""} {
    ${fields.join("\n")}
    ${clazz}(Properties props){super(props);${states.length ? `registerDefaultState(stateDefinition.any()${defaults});` : ""}}
    ${states.length ? `@Override protected void createBlockStateDefinition(StateDefinition.Builder<Block,BlockState> builder){builder.add(${declarations});}` : ""}
    ${has("collision") ? shape("getCollisionShape", "collision") : ""}
    ${has("selection") ? shape("getShape", "selection") : ""}
    static int light(BlockState state){${overrides("light", String)}return ${block.light ?? 0};}
    ${has("redstone") ? `@Override protected boolean isSignalSource(BlockState state){return true;} @Override protected int getSignal(BlockState state,BlockGetter level,BlockPos pos,Direction side){${overrides("redstone", (value) => String(value.output))}return ${block.redstone?.output ?? 0};}` : ""}
    ${block.events?.onRandomTick ? `@Override protected void randomTick(BlockState state,net.minecraft.server.level.ServerLevel level,BlockPos pos,net.minecraft.util.RandomSource random){ContentEvents.block(level,state,pos,"onRandomTick",java.util.Map.of());}` : ""}
    ${block.tickInterval ? `@Override protected void tick(BlockState state,net.minecraft.server.level.ServerLevel level,BlockPos pos,net.minecraft.util.RandomSource random){ContentEvents.block(level,state,pos,"onTick",java.util.Map.of());if(level.getBlockState(pos).is(this))level.scheduleTick(pos,this,${block.tickInterval});}` : ""}
    ${block.events?.onPlace || block.tickInterval ? `@Override protected void onPlace(BlockState state,Level level,BlockPos pos,BlockState old,boolean moving){super.onPlace(state,level,pos,old,moving);if(!level.isClientSide && old.getBlock()!=this){${block.events?.onPlace ? 'ContentEvents.block(level,state,pos,"onPlace",Map.of("previousTypeId",ContentEvents.blockId(old)));' : ""}${block.tickInterval ? `level.scheduleTick(pos,this,${block.tickInterval});` : ""}}}` : ""}
    ${
      block.container||block.blockEntity
        ? `@Override public BlockEntity newBlockEntity(BlockPos pos,BlockState state){return new Storage${index}(pos,state);}
      @Override protected void onRemove(BlockState state,Level level,BlockPos pos,BlockState next,boolean moving){if(!state.is(next.getBlock())&&level.getBlockEntity(pos) instanceof Container inventory){Containers.dropContents(level,pos,inventory);}super.onRemove(state,level,pos,next,moving);}`
        : ""
    }
    ${
      block.container || block.craftingTable
        ? `@Override protected InteractionResult useWithoutItem(BlockState state,Level level,BlockPos pos,Player player,BlockHitResult hit){
       if(!level.isClientSide){${block.container ? "if(level.getBlockEntity(pos) instanceof MenuProvider provider)player.openMenu(provider);" : `player.openMenu(new SimpleMenuProvider((id,inv,p)->new RWStationMenu(id,inv,ContainerLevelAccess.create(level,pos),this),Component.literal(${JSON.stringify(block.craftingTable!.title)})));`}
       ${block.events?.onInteract ? 'if(player instanceof ServerPlayer p)ContentEvents.block(level,state,pos,"onInteract",Map.of("player",ContentEvents.player(p)));' : ""}}
       return InteractionResult.sidedSuccess(level.isClientSide);}`
        : block.events?.onInteract
          ? '@Override protected InteractionResult useWithoutItem(BlockState state,Level level,BlockPos pos,Player player,BlockHitResult hit){if(!level.isClientSide && player instanceof ServerPlayer p) ContentEvents.block(level,state,pos,"onInteract",Map.of("player",ContentEvents.player(p)));return super.useWithoutItem(state,level,pos,player,hit);}'
          : ""
    }
  }`;
}
