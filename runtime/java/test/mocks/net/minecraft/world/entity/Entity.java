package net.minecraft.world.entity;
public class Entity {
 public double x,y,z;
 public Object server;
 private String state="idle";
 public void moveTo(double x,double y,double z){this.x=x;this.y=y;this.z=z;}
 public String getStringUUID(){return "00000000-0000-0000-0000-000000000001";}
 public EntityType getType(){return EntityType.INSTANCE;}
 public String rimeweaveState(){return state;}
 public void rimeweaveEvent(String event){if(!event.equals("mock:go"))throw new IllegalArgumentException(event);state="walking";rimeweave.mod_mock.EntityEvents.emit(server,getStringUUID(),event);}
}
