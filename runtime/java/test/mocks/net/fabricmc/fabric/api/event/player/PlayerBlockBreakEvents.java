package net.fabricmc.fabric.api.event.player;
import net.fabricmc.fabric.api.event.Event;
public final class PlayerBlockBreakEvents {
 public interface Before {boolean beforeBlockBreak(Object level,Object player,Object pos,Object state,Object blockEntity);}
 public interface After {void afterBlockBreak(Object level,Object player,Object pos,Object state,Object blockEntity);}
 public static final Event<Before> BEFORE=new Event<>();
 public static final Event<After> AFTER=new Event<>();
}
