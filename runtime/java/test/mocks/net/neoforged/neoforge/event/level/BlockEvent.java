package net.neoforged.neoforge.event.level;
public class BlockEvent {
 public static class BreakEvent {
  private final Object player,level,pos,state; private boolean canceled;
  public BreakEvent(Object player,Object level,Object pos,Object state){this.player=player;this.level=level;this.pos=pos;this.state=state;}
  public Object getPlayer(){return player;} public Object getLevel(){return level;}
  public Object getPos(){return pos;} public Object getState(){return state;}
  public boolean isCanceled(){return canceled;} public void setCanceled(boolean canceled){this.canceled=canceled;}
 }
}
