package net.minecraft;
public class class_1297 {
 public double x,y,z;
 public Object server;
 private String state="idle";
 public void method_24203(double x,double y,double z){this.x=x;this.y=y;this.z=z;}
 public String method_5845(){return "00000000-0000-0000-0000-000000000001";}
 public class_1299 method_5864(){return class_1299.INSTANCE;}
 public String rimeweaveState(){return state;}
 public void rimeweaveEvent(String event){if(!event.equals("mock:go"))throw new IllegalArgumentException(event);state="walking";rimeweave.mod_mock.EntityEvents.emit(server,method_5845(),event);}
}
