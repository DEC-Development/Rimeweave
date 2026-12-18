package net.neoforged.neoforge.event.entity.player;
public class PlayerEvent {
 private final Object player;
 public PlayerEvent(Object player){this.player=player;}
 public Object getEntity(){return player;}
 public static class PlayerLoggedInEvent extends PlayerEvent {public PlayerLoggedInEvent(Object player){super(player);}}
 public static class PlayerLoggedOutEvent extends PlayerEvent {public PlayerLoggedOutEvent(Object player){super(player);}}
}
