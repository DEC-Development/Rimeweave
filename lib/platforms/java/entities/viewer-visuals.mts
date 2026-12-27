import type { VisualProperty } from "../../../../sdk/visual-property.mts";

/** Reserve separate metadata entries. Only a targeted packet ever changes the client's copy. */
export function javaViewerVisuals(properties: readonly VisualProperty[], clazz: string) {
  if (!properties.length) return { fields: "", defaults: "" };
  const fields = properties.map(
    (_, i) =>
      `private static final EntityDataAccessor<Float> RW_VIEW_${i}=SynchedEntityData.defineId(${clazz}.class,EntityDataSerializers.FLOAT);`,
  );
  const defaults = properties.map(
    ({ initial }, i) => `builder.define(RW_VIEW_${i},${Number(initial)}f);`,
  );
  const cases = properties.map(({ key }, i) => `case "${key}" -> RW_VIEW_${i};`);
  return {
    defaults: defaults.join(""),
    fields: `
  ${fields.join("\n  ")}
  private final java.util.Map<net.minecraft.server.level.ServerPlayer,java.util.Map<String,Float>> rwViews=new java.util.WeakHashMap<>();
  private static EntityDataAccessor<Float> rwKey(String key){
    return switch(key){
      ${cases.join("\n      ")}
      default -> throw new IllegalArgumentException("Unknown viewer property: "+key);
    };
  }
  public void rwSetVisual(String key,float value){entityData.set(rwKey(key),value);}
  public float rwVisual(String key){return entityData.get(rwKey(key));}
  private void rwSend(net.minecraft.server.level.ServerPlayer viewer,String key,float value){
    var item=SynchedEntityData.DataValue.create(rwKey(key),value);
    viewer.connection.send(new net.minecraft.network.protocol.game.ClientboundSetEntityDataPacket(getId(),java.util.List.of(item)));
  }
  public void rwOverride(net.minecraft.server.level.ServerPlayer viewer,String key,Float value){
    float initial=rwVisual(key);
    if(value==null){
      var current=rwViews.get(viewer);
      if(current==null || current.remove(key)==null)return;
      if(current.isEmpty())rwViews.remove(viewer);
    }else{
      var current=rwViews.computeIfAbsent(viewer,p->new java.util.HashMap<>());
      if(value.equals(current.put(key,value)))return;
    }
    if(viewer.level()==level())rwSend(viewer,key,value==null?initial:value);
  }
  @Override public void startSeenByPlayer(net.minecraft.server.level.ServerPlayer viewer){
    super.startSeenByPlayer(viewer);
    var current=rwViews.get(viewer);
    if(current!=null)current.forEach((key,value)->rwSend(viewer,key,value));
  }`,
  };
}
