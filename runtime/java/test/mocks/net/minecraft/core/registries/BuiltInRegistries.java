package net.minecraft.core.registries;
public final class BuiltInRegistries {
 public static final Registry BLOCK=new Registry(),ITEM=new Registry();
 public static class Registry {public String getKey(Object block){return block.toString();}}
}
