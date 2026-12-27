import { liveScreenSource } from "../ui/live-screen.mts";

/** Shared selection and transfer semantics for both Bedrock UI transports. */
export const storageFormSource = (flow = false) => `
  const players=new Set(),menus=new Set();
  const itemName=item=>item.nameTag||names[item.typeId]||item.typeId.split(':').pop().replaceAll('_',' ');
  function sameStack(a,b){
    if(!a||!b)return a===b;
    return a.typeId===b.typeId && a.amount===b.amount && a.nameTag===b.nameTag &&
      a.lockMode===b.lockMode && (a.maxAmount===1 || a.isStackable===false || a.isStackableWith(b));
  }
  function withAmount(item,amount){
    if(!amount)return undefined;
    const next=item.clone();
    next.amount=amount;
    return next;
  }
  // Selection only reserves a slot number. Esc, disconnects and invalidated forms
  // never leave an item outside its original inventory.
  function moveSelection(storage,personal,player,pick,target,displayed){
    const source=pick.slot;
    const read=slot=>slot<storage.size?storage.getItem(slot):personal.getItem(slot-storage.size);
    const from=read(source),to=read(target);
    if(!from||!sameStack(from,pick.item)||!sameStack(to,displayed))return;
    const crossesInventory=(source<storage.size)!==(target<storage.size);
    const locked=item=>item?.lockMode==='slot'||(crossesInventory&&item?.lockMode==='inventory');
    if(locked(from)||locked(to))return pick;
    let remaining,destination,moved;
    if(to&&!from.isStackableWith(to)){
      if(pick.amount!==from.amount)return pick;
      remaining=to;
      destination=from;
      moved=from.amount;
    }else{
      moved=Math.min(pick.amount,from.maxAmount-(to?.amount??0));
      if(moved<=0)return pick;
      remaining=withAmount(from,from.amount-moved);
      destination=withAmount(to??from,(to?.amount??0)+moved);
    }
    // Commit both storage edits in one structure save. Roll back player slots
    // if a native write or persistence fails before the commit.
    const items=storage.rwStructureInventory&&(source<storage.size||target<storage.size)?readItems(storage,storage.size):undefined;
    const undo=[];
    function put(slot,item,old){
      if(items&&slot<storage.size){items[slot]=item;return;}
      const container=slot<storage.size?storage:personal;
      const index=slot<storage.size?slot:slot-storage.size;
      container.setItem(index,item);
      undo.push({container,index,old});
    }
    try{
      put(source,remaining,from);
      put(target,destination,to);
      if(items)storage.replace(items,player);
    }catch(error){
      for(const change of undo.reverse())change.container.setItem(change.index,change.old);
      throw error;
    }
    if(moved<pick.amount)return {slot:source,item:remaining,amount:pick.amount-moved};
    if(pick.single&&moved<from.amount)return {slot:source,item:remaining,amount:1,single:true};
  }
  function adjustAmount(pick,action){
    const total=pick.item.amount;
    switch(action){
      case '1':pick.amount=1;break;
      case '1/2':pick.amount=Math.ceil(total/2);break;
      case 'All':pick.amount=total;break;
      case '-':pick.amount=Math.max(1,pick.amount-1);break;
      case '+':pick.amount=Math.min(total,pick.amount+1);break;
      default:return;
    }
    pick.single=action==='1';
  }
  ${flow ? liveScreenSource : ""}
  async function open(player,dimension,pos,plan){
    const id=dimension.id+":"+pos.x+","+pos.y+","+pos.z;if(menus.has(id)||players.has(player.id))return;
    menus.add(id);players.add(player.id);
    const valid=()=>player.dimension.id===dimension.id&&dimension.getBlock(pos)?.typeId===plan.block&&Math.hypot(player.location.x-pos.x,player.location.y-pos.y,player.location.z-pos.z)<=8;
    let pick;
    try{
      ${flow ? "if(plan.live)return await showLiveScreen(player,dimension,pos,plan,valid);" : ""}
      while(valid()){
        const storage=resolve(dimension,pos),personal=player.getComponent('minecraft:inventory').container;
        const displayed=plan.formCells?[...readItems(storage,storage.size),...readItems(personal,personal.size)]:[];
        if(pick&&!sameStack(pick.item,displayed[pick.slot]))pick=undefined;
        const form=new Form().title(plan.formTitle??plan.title).body(plan.formCells?'Select a stack, choose an amount, then select its destination.':'Select a stored item to withdraw it, or a player inventory item to deposit it.');
        const label=(item,slot)=>String(slot+1)+'. '+(item?item.typeId+' × '+item.amount:'Empty');
        function button(item,slot,section){
          if(!plan.formTitle){form.button(section+' '+label(item,slot));return;}
          const marker=pick?.slot===slot?'§r§e§r':'';
          const text=item?marker+itemName(item):'§r';
          const icon=item&&icons[item.typeId];if(icon)form.button(text,icon);else form.button(text);
        }
        if(plan.formCells){for(const slot of plan.formCells){
          if(slot==='Refresh')form.button(slot);
          else if(typeof slot==='string'){
            const label=slot==='amount'?String(pick?.amount):slot;
            form.button(pick&&pick.item.amount>1?label:' ');
          }else if(slot<0)form.button(' ');
          else button(displayed[slot],slot);
        }}else{
          for(let slot=0;slot<storage.size;slot++)button(storage.getItem(slot),slot,'Storage');
          for(let slot=0;slot<personal.size;slot++)button(personal.getItem(slot),slot,'Inventory');
        }
        if(plan.display){
          const raw=resolve.owner(dimension,pos)?.getDynamicProperty('rw:data:rw_screen_values');
          const values=raw?JSON.parse(raw):plan.display;
          for(const value of values.length===plan.display.length?values:plan.display)form.button(value||' ');
        }
        // After the interactive cells and display fields, one read-only count per real slot.
        for(const item of displayed)form.button(item?.amount>1?String(item.amount):' ');
        const answer=await form.show(player);
        if(answer.canceled||answer.selection===undefined||!valid())return;
        const slot=plan.formCells?plan.formCells[answer.selection]:answer.selection;
        if(slot==='Refresh')continue;
        if(typeof slot==='string'){
          if(pick&&pick.item.amount>1)adjustAmount(pick,slot);
          continue;
        }
        if(!Number.isInteger(slot)||slot<0||slot>=storage.size+personal.size)continue;
        if(plan.formCells){
          if(!pick){
            const item=displayed[slot];
            if(item&&item.lockMode!=='slot')pick={slot,item,amount:item.amount};
          }else if(slot===pick.slot)pick=undefined;
          else {
            const touchesStorage=pick.slot<storage.size||slot<storage.size;
            pick=moveSelection(storage,personal,player,pick,slot,displayed[slot]);
            // Let the change handler publish its state before reading the next grid snapshot.
            if(touchesStorage&&plan.display&&plan.observe)
              await new Promise(done=>system.runTimeout(done,storage.rwStructureInventory?2:3));
          }
          continue;
        }
        if(slot<storage.size)resolve.transfer(storage,slot,personal,player);
        else resolve.transfer(personal,slot-storage.size,storage,player);
      }
    }catch(error){console.warn('Rimeweave container: '+error);}
    finally{
      menus.delete(id);players.delete(player.id);
    }
  }
`;
