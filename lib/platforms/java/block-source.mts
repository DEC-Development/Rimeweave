import type {BlockBox,BlockDefinition} from "../../../sdk/block.mts";

export const javaBlockPropertySource=`
static final class RWProperty<T extends Comparable<T>> extends net.minecraft.world.level.block.state.properties.Property<T> {
  private final java.util.List<T> values;
  RWProperty(String name,Class<T> type,java.util.List<T> values){super(name,type);this.values=java.util.List.copyOf(values);}
  @Override public java.util.Collection<T> getPossibleValues(){return values;}
  @Override public String getName(T value){return value.toString();}
  @Override public java.util.Optional<T> getValue(String name){return values.stream().filter(value->getName(value).equals(name)).findFirst();}
  @Override public boolean equals(Object obj){return super.equals(obj)&&obj instanceof RWProperty<?> other&&values.equals(other.values);}
  @Override public int generateHashCode(){return 31*super.generateHashCode()+values.hashCode();}
}`;

export function javaBlockSource(block:BlockDefinition,clazz:string,index=0){
  const states=Object.entries(block.states??{});
  const fields=states.map(([name,values],index)=>{
    const type=typeof values[0]==="boolean"?"Boolean":typeof values[0]==="number"?"Integer":"String";
    return `static final RWProperty<${type}> STATE_${index}=new RWProperty<>("${name}",${type}.class,java.util.List.of(${values.map(value=>JSON.stringify(value)).join(",")}));`;
  });
  const defaults=states.map(([,values],index)=>`.setValue(STATE_${index},${JSON.stringify(values[0])})`).join("");
  const declarations=states.map((_,index)=>`STATE_${index}`).join(",");
  const shape=(name:string,box:BlockBox|false)=>`@Override protected net.minecraft.world.phys.shapes.VoxelShape ${name}(BlockState state,BlockGetter level,BlockPos pos,net.minecraft.world.phys.shapes.CollisionContext context){return ${box===false?"net.minecraft.world.phys.shapes.Shapes.empty()":`Block.box(${[...box.from,...box.to].join(",")})`};}`;
  return `static final class ${clazz} extends Block ${block.container?"implements EntityBlock":""} {
    ${fields.join("\n")}
    ${clazz}(Properties props){super(props);${states.length?`registerDefaultState(stateDefinition.any()${defaults});`:""}}
    ${states.length?`@Override protected void createBlockStateDefinition(StateDefinition.Builder<Block,BlockState> builder){builder.add(${declarations});}`:""}
    ${block.collision===undefined?"":shape("getCollisionShape",block.collision)}
    ${block.selection?shape("getShape",block.selection):""}
    ${block.redstone?`@Override protected boolean isSignalSource(BlockState state){return true;} @Override protected int getSignal(BlockState state,BlockGetter level,BlockPos pos,Direction side){return ${block.redstone.output};}`:""}
    ${block.events?.onRandomTick?`@Override protected void randomTick(BlockState state,net.minecraft.server.level.ServerLevel level,BlockPos pos,net.minecraft.util.RandomSource random){ContentEvents.block(level,state,pos,"onRandomTick",java.util.Map.of());}`:""}
    ${block.events?.onPlace?'@Override protected void onPlace(BlockState state,Level level,BlockPos pos,BlockState old,boolean moving){super.onPlace(state,level,pos,old,moving);if(!level.isClientSide && old.getBlock()!=this) ContentEvents.block(level,state,pos,"onPlace",Map.of("previousTypeId",ContentEvents.blockId(old)));}':""}
    ${block.container?`@Override public BlockEntity newBlockEntity(BlockPos pos,BlockState state){return new Storage${index}(pos,state);}
      @Override protected void onRemove(BlockState state,Level level,BlockPos pos,BlockState next,boolean moving){if(!state.is(next.getBlock())&&level.getBlockEntity(pos) instanceof Container inventory){Containers.dropContents(level,pos,inventory);}super.onRemove(state,level,pos,next,moving);}`:""}
    ${block.container||block.craftingTable?`@Override protected InteractionResult useWithoutItem(BlockState state,Level level,BlockPos pos,Player player,BlockHitResult hit){
       if(!level.isClientSide){${block.container?"if(level.getBlockEntity(pos) instanceof MenuProvider provider)player.openMenu(provider);":`player.openMenu(new SimpleMenuProvider((id,inv,p)->new RWStationMenu(id,inv,ContainerLevelAccess.create(level,pos),this),Component.literal(${JSON.stringify(block.craftingTable!.title)})));`}
       ${block.events?.onInteract?'if(player instanceof ServerPlayer p)ContentEvents.block(level,state,pos,"onInteract",Map.of("player",ContentEvents.player(p)));':""}}
       return InteractionResult.sidedSuccess(level.isClientSide);}`:block.events?.onInteract?'@Override protected InteractionResult useWithoutItem(BlockState state,Level level,BlockPos pos,Player player,BlockHitResult hit){if(!level.isClientSide && player instanceof ServerPlayer p) ContentEvents.block(level,state,pos,"onInteract",Map.of("player",ContentEvents.player(p)));return super.useWithoutItem(state,level,pos,player,hit);}':""}
  }`;
}
