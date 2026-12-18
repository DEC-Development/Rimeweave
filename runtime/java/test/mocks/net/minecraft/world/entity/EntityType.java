package net.minecraft.world.entity;
import net.minecraft.world.level.Level;
public class EntityType {
 public static final EntityType INSTANCE=new EntityType();
 public static java.util.Optional<EntityType> byString(String type){return type.equals("mock:probe")?java.util.Optional.of(INSTANCE):java.util.Optional.empty();}
 public Entity create(Level level){Entity value=new Entity();value.server=level.server;return value;}
}
