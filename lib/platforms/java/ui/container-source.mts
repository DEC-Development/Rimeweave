import { progressSteps } from "../../../../sdk/ui/layout.mts";
import type { Config } from "../../../project/types.mts";
import type { ContentDefinitions } from "../../../compiler/content.mts";
import { containerScreenLayout } from "../../../compiler/ui/container.mts";

/** Native menu registration, slot synchronization and client presentation share the compiled slot layout. */
export function javaContainerSources(c: Config, content: ContentDefinitions, neo: boolean) {
  const screens = content.blocks.flatMap((block, index) =>
    block.container?.screen ? [{ block, index, layout: containerScreenLayout(block) }] : [],
  );
  if (!screens.length) return undefined;
  const pkg = `rimeweave.mod_${c.id}`;
  const specs = screens.map(
    ({ block, index, layout }) =>
      `static final Spec SPEC_${index}=new Spec(${block.container!.rows}, new int[][]{${layout.slots.map((s) => `{${s.x},${s.y}}`).join(",")}},${JSON.stringify(JSON.stringify(layout.live?.primitives ?? layout.decoration))},${JSON.stringify(layout.live ? JSON.stringify(layout.live.values) : "")},${JSON.stringify(JSON.stringify(layout.animation ?? null))},${!!block.events?.onContainerChange});`,
  );
  const fields = screens.map(({ block, index }) => {
    const factory = `new MenuType<Menu>((id,inv)->client(${index},id,inv),FeatureFlags.DEFAULT_FLAGS)`;
    return neo
      ? `static final Supplier<MenuType<Menu>> TYPE_${index}=MENUS.register("${block.id}_screen",()->${factory});`
      : `static final MenuType<Menu> TYPE_${index}=Registry.register(BuiltInRegistries.MENU,ResourceLocation.parse("${c.id}:${block.id}_screen"),${factory});`;
  });
  const common = `package ${pkg};
import java.util.function.Supplier;
import net.minecraft.core.Registry;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.world.flag.FeatureFlags;
import net.minecraft.world.Container;
import net.minecraft.world.SimpleContainer;
import net.minecraft.world.entity.player.Inventory;
import net.minecraft.world.entity.player.Player;
import net.minecraft.world.inventory.*;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.block.entity.BlockEntity;
import net.minecraft.server.level.ServerPlayer;
import java.util.HashMap;
import java.util.Map;
${neo ? "import net.neoforged.bus.api.IEventBus;import net.neoforged.neoforge.registries.DeferredRegister;" : ""}
public final class ContainerMenus {
  record Spec(int rows,int[][] positions,String decoration,String defaults,String animation,boolean observe){}
  ${neo ? `static final DeferredRegister<MenuType<?>> MENUS=DeferredRegister.create(BuiltInRegistries.MENU,"${c.id}");` : ""}
  ${specs.join("\n")}
  ${fields.join("\n")}
  public static void register(${neo ? "IEventBus bus" : ""}){${neo ? "MENUS.register(bus);" : ""}}
  static Spec spec(int index){return switch(index){${screens.map(({ index }) => `case ${index}->SPEC_${index};`).join("")}default->throw new IllegalArgumentException("Unknown container menu");};}
  static MenuType<Menu> type(int index){return switch(index){${screens.map(({ index }) => `case ${index}->TYPE_${index}${neo ? ".get()" : ""};`).join("")}default->throw new IllegalArgumentException("Unknown container menu");};}
  static Menu client(int index,int id,Inventory inv){return open(index,id,inv,new SimpleContainer(spec(index).positions().length));}
  static Menu open(int index,int id,Inventory inv,Container storage){return new Menu(type(index),id,inv,storage,spec(index));}
  static final class Menu extends AbstractContainerMenu {
    final Container storage;final Spec spec;final int count;
    // Menu properties carry 16-bit units. Only changed units are sent after opening.
    final char[] units;
    boolean dirty;
    String snapshot;
    Menu(MenuType<Menu> type,int id,Inventory inv,Container storage,Spec spec){
      super(type,id);this.storage=storage;this.spec=spec;count=spec.positions().length;checkContainerSize(storage,count);storage.startOpen(inv.player);
      units=new char[spec.defaults().isEmpty()?0:512];
      if(units.length>0){
        snapshot=spec.defaults();
        addDataSlots(new ContainerData(){
          public int getCount(){return units.length;}
          public int get(int i){
            if(storage instanceof RWBlockData block){
              if(i==0){String value=block.rwData().getString("rw_screen_values");snapshot=value.isEmpty()?spec.defaults():value;}
              return i<snapshot.length()?snapshot.charAt(i):0;
            }
            return units[i];
          }
          public void set(int i,int value){units[i]=(char)value;dirty=true;}
        });
      }
      for(int i=0;i<count;i++){int[] pos=spec.positions()[i];addSlot(new Slot(storage,i,8+pos[0],18+pos[1]));}
      for(int row=0;row<3;row++)for(int col=0;col<9;col++)addSlot(new Slot(inv,col+row*9+9,8+col*18,spec.rows()*18+31+row*18));
      for(int col=0;col<9;col++)addSlot(new Slot(inv,col,8+col*18,spec.rows()*18+89));
    }
    @Override public boolean stillValid(Player player){return storage.stillValid(player);}
    @Override public void removed(Player player){super.removed(player);storage.stopOpen(player);}
    static Map<String,Object> stack(ItemStack item){return Map.of("typeId",BuiltInRegistries.ITEM.getKey(item.getItem()).toString(),"count",item.getCount());}
    @Override public void clicked(int slot,int button,ClickType type,Player player){
      if(!spec.observe()||!(player instanceof ServerPlayer server)||!(storage instanceof BlockEntity block)){super.clicked(slot,button,type,player);return;}
      ItemStack[] before=new ItemStack[count];for(int i=0;i<count;i++)before[i]=storage.getItem(i).copy();
      super.clicked(slot,button,type,player);
      for(int i=0;i<count;i++){ItemStack after=storage.getItem(i);if(ItemStack.matches(before[i],after))continue;Map<String,Object> data=new HashMap<>();data.put("slot",i);data.put("player",ContentEvents.player(server));if(!before[i].isEmpty())data.put("previous",stack(before[i]));if(!after.isEmpty())data.put("current",stack(after));ContentEvents.block(server.level(),block.getBlockState(),block.getBlockPos(),"onContainerChange",data);}
    }
    @Override public ItemStack quickMoveStack(Player player,int index){
      if(index<0||index>=slots.size())return ItemStack.EMPTY;Slot slot=slots.get(index);if(!slot.hasItem())return ItemStack.EMPTY;
      ItemStack stack=slot.getItem(),original=stack.copy();
      if(index<count){if(!moveItemStackTo(stack,count,slots.size(),true))return ItemStack.EMPTY;}
      else if(!moveItemStackTo(stack,0,count,false))return ItemStack.EMPTY;
      if(stack.isEmpty())slot.setByPlayer(ItemStack.EMPTY);else slot.setChanged();
      return original;
    }
  }
}`;
  const registrations = screens
    .map(({ index }) =>
      neo
        ? `event.register(ContainerMenus.TYPE_${index}.get(),Screen::new);`
        : `MenuScreens.register(ContainerMenus.TYPE_${index},Screen::new);`,
    )
    .join("");
  const client = `package ${pkg};
import com.google.gson.*;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.screens.MenuScreens;
import net.minecraft.client.gui.screens.inventory.AbstractContainerScreen;
import net.minecraft.network.chat.Component;
import net.minecraft.world.entity.player.Inventory;
${neo ? "import net.neoforged.bus.api.IEventBus;import net.neoforged.neoforge.client.event.RegisterMenuScreensEvent;" : ""}
public final class ContainerClient {
  public static void register(${neo ? "IEventBus bus" : ""}){${neo ? "bus.addListener(ContainerClient::screens);" : registrations}}
  ${neo ? `private static void screens(RegisterMenuScreensEvent event){${registrations}}` : ""}
  static final class Screen extends AbstractContainerScreen<ContainerMenus.Menu>{
    JsonArray current=new JsonArray();
    JsonArray frame(){
      if(menu.units.length==0)return decoration;
      if(!menu.dirty)return current;
      int length=0;while(length<menu.units.length&&menu.units[length]!=0)length++;
      if(length==0)return current;
      JsonArray values;
      try{values=JsonParser.parseString(new String(menu.units,0,length)).getAsJsonArray();}
      catch(JsonParseException | IllegalStateException incomplete){return current;}
      if(values.size()!=decoration.size())return current;
      JsonArray next=new JsonArray();
      for(int i=0;i<decoration.size();i++){
        String value=values.get(i).getAsString();if(value.isEmpty())continue;
        JsonObject node=decoration.get(i).getAsJsonObject().deepCopy();
        if(node.has("clip") || node.has("opacity")){
          int styleLength=(node.has("clip")?4:0)+(node.has("opacity")?4:0);
          if(value.length()<styleLength)return current;
          try{
            if(node.has("clip")){
              node.getAsJsonObject("clip").addProperty("fraction",1-(Integer.parseInt(value.substring(1,4))-100)/100.0);
              value=value.substring(4);
            }
            if(node.has("opacity")){
              node.addProperty("opacity",(Integer.parseInt(value.substring(1,4))-100)/100.0);
              value=value.substring(4);
            }
          }catch(NumberFormatException incomplete){return current;}
        }
        switch(node.get("kind").getAsString()){
          case "text" -> node.addProperty("text",value);
          case "progress" -> {
            node.addProperty("kind","rect");
            JsonObject base=node.deepCopy();base.add("color",node.get("background"));next.add(base);
            int width=Math.round(node.get("width").getAsInt()*Integer.parseInt(value)/${progressSteps}f);
            if(width==0)continue;
            node.addProperty("width",width);
          }
        }
        next.add(node);
      }
      menu.dirty=false;current=next;return current;
    }
    final JsonArray decoration;final JsonObject animation;long start;
    Screen(ContainerMenus.Menu menu,Inventory inv,Component title){super(menu,inv,title);imageWidth=176;imageHeight=114+menu.spec.rows()*18;inventoryLabelY=imageHeight-94;decoration=JsonParser.parseString(menu.spec.decoration()).getAsJsonArray();JsonElement a=JsonParser.parseString(menu.spec.animation());animation=a.isJsonObject()?a.getAsJsonObject():null;start=System.nanoTime();}
    @Override protected void renderBg(GuiGraphics graphics,float partialTick,int mouseX,int mouseY){
      int x=leftPos,y=topPos;graphics.fill(x,y,x+imageWidth,y+imageHeight,0xff29313a);graphics.renderOutline(x,y,imageWidth,imageHeight,0xff66717e);
      graphics.fill(x+4,y+16,x+imageWidth-4,y+18+menu.spec.rows()*18,0xff1d242c);
      UiMotion.draw(graphics,frame(),x+8,y+18,UiMotion.sample(animation,start),start);
      for(var slot:menu.slots){int sx=x+slot.x,sy=y+slot.y;graphics.fill(sx-1,sy-1,sx+17,sy+17,0xff101820);graphics.renderOutline(sx-1,sy-1,18,18,0xff5a6875);}
    }
    @Override protected void renderLabels(GuiGraphics graphics,int mouseX,int mouseY){graphics.drawString(font,title,titleLabelX,titleLabelY,0xffe6edf3,false);graphics.drawString(font,playerInventoryTitle,inventoryLabelX,inventoryLabelY,0xffe6edf3,false);}
    @Override public void render(GuiGraphics graphics,int mouseX,int mouseY,float partialTick){super.render(graphics,mouseX,mouseY,partialTick);renderTooltip(graphics,mouseX,mouseY);}
  }
}`;
  return { common, client };
}
