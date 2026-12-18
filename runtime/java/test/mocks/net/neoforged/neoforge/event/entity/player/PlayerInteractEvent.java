package net.neoforged.neoforge.event.entity.player;
import net.minecraft.world.InteractionResult;
public class PlayerInteractEvent {
  private final Object player,level,pos,stack;
  private boolean canceled;
  public InteractionResult result=InteractionResult.PASS;
  PlayerInteractEvent(Object player,Object level,Object pos,Object stack){this.player=player;this.level=level;this.pos=pos;this.stack=stack;}
  public Object getEntity(){return player;} public Object getLevel(){return level;}
  public Object getPos(){return pos;} public Object getItemStack(){return stack;}
  public boolean isCanceled(){return canceled;} public void setCanceled(boolean value){canceled=value;}
  public void setCancellationResult(InteractionResult value){result=value;}
  public static class RightClickItem extends PlayerInteractEvent {
    public RightClickItem(Object p,Object l,Object s){super(p,l,null,s);}
  }
  public static class RightClickBlock extends PlayerInteractEvent {
    public RightClickBlock(Object p,Object l,Object pos){super(p,l,pos,null);}
  }
}