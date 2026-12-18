package net.minecraft.world.entity;
import net.minecraft.world.level.Level;
public class EntityType {
 public static java.util.Optional<EntityType> byString(String type){return type.equals("minecraft:pig")?java.util.Optional.of(new EntityType()):java.util.Optional.empty();}
 public Entity create(Level level){return new Entity();}
}
