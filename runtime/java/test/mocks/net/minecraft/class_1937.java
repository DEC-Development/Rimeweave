package net.minecraft;
public class class_1937 {
 public static final class_5321 field_25179=new class_5321(),field_25180=new class_5321(),field_25181=new class_5321();
 public static String lastId;
 public final boolean field_9236=false;
 public Object method_8320(Object pos){return pos;}
 public final Object server;
 private final java.util.Map<java.util.UUID,class_1297> entities=new java.util.LinkedHashMap<>();
 public class_1937(Object server){this.server=server;}
 public boolean method_8649(class_1297 e){if(e.x!=1||e.y!=2||e.z!=3)throw new AssertionError("position");lastId=e.method_5845();entities.put(java.util.UUID.fromString(lastId),e);return true;}
 public Iterable<class_1297> method_27909(){return entities.values();}
 public java.util.List<class_1297> method_18198(class_1299 type,java.util.function.Predicate<class_1297> predicate){return entities.values().stream().filter(e->e.method_5864()==type).filter(predicate).toList();}
 public class_1297 method_14190(java.util.UUID id){return entities.get(id);}
public class_5321 method_27983(){return field_25179;}
}
