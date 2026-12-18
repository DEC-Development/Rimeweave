package net.fabricmc.fabric.api.event.player;
import net.fabricmc.fabric.api.event.Event;
public interface UseBlockCallback {
  Event<UseBlockCallback> EVENT=new Event<>();
  Object interact(Object player,Object level,Object hand,Object hit);
}
