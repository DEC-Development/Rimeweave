package net.minecraft.world.level;
import net.minecraft.resources.ResourceKey;
import net.minecraft.world.entity.Entity;
public class Level {
 public static final ResourceKey OVERWORLD=new ResourceKey(),NETHER=new ResourceKey(),END=new ResourceKey();
 public static String lastId;
 public final Object server;
 private final java.util.Map<java.util.UUID,Entity> entities=new java.util.LinkedHashMap<>();
 public Level(Object server){this.server=server;}
 public boolean addFreshEntity(Entity e){if(e.x!=1||e.y!=2||e.z!=3)throw new AssertionError("position");lastId=e.getStringUUID();entities.put(java.util.UUID.fromString(lastId),e);return true;}
 public Iterable<Entity> getAllEntities(){return entities.values();}
 public Entity getEntity(java.util.UUID id){return entities.get(id);}
}
