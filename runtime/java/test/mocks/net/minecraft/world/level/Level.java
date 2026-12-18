package net.minecraft.world.level;
import net.minecraft.resources.ResourceKey;
import net.minecraft.world.entity.Entity;
public class Level {
 public static final ResourceKey OVERWORLD=new ResourceKey(),NETHER=new ResourceKey(),END=new ResourceKey();
 public static String lastId;
 public boolean addFreshEntity(Entity e){if(e.x!=1||e.y!=2||e.z!=3)throw new AssertionError("position");lastId=e.getStringUUID();return true;}
}
