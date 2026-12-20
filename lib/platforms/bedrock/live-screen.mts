/** Stable Script API DDUI. All controls are added before show(). A slot is
 * reserved by index only; a button callback revalidates both stacks on commit. */
export const liveScreenSource = `
  async function showLiveScreen(player,dimension,pos,plan,valid){
    const {CustomForm,ObservableNumber,ObservableString,ObservableBoolean}=liveUi;
    const form=new CustomForm(player,plan.title);
    const {slots,nodes,pack,progressSteps}=plan.live;
    // Even a disabled DDUI slider requires a client-writable value binding.
    // Progress is display-only. Brewing never reads the bound value.
    const inputNumber=value=>new ObservableNumber(value,{clientWritable:true});
    const text=value=>new ObservableString(value,{clientWritable:false});
    const flag=value=>new ObservableBoolean(value,{clientWritable:false});
    // Keep read-only label values locally to avoid a native read per inventory
    // slot on every poll. Only Amount needs a fresh read before a write.
    const cache=new Map();
    const set=(field,value)=>{
      if(field===amount){if(field.getData()!==value)field.setData(value);return;}
      if(cache.has(field)?cache.get(field)!==value:field.getData()!==value)field.setData(value);
      cache.set(field,value);
    };
    const updates=[],images=[];
    const labels=slots.map(slot=>slot.label||'Slot '+(slot.index+1));
    for(const node of nodes){
      const initial=plan.display[node.index];
      const visible=flag(!!initial);
      if(node.kind==='progress'){
        const progress=inputNumber(0);
        form.slider('Progress',progress,0,100,{step:1,disabled:true,visible});
        updates.push(values=>{
          const value=values[node.index];
          set(visible,!!value);
          set(progress,Math.round(100*Number(value)/progressSteps));
        });
      }else if(node.kind==='text'){
        const label=text('');
        form.label(label,{visible});
        updates.push(values=>{
          const value=values[node.index];
          set(visible,!!value&&!labels.includes(value));
          set(label,value);
        });
      }else if(node.kind==='image'&&typeof form.image==='function'){
        images.push(()=>form.image(node.texture,pack,{visible}));
        updates.push(values=>set(visible,!!values[node.index]));
      }
    }
    const choice=inputNumber(0);
    const amount=inputNumber(1);
    const maximum=new ObservableNumber(2,{clientWritable:false}),fixed=flag(true);
    const selection=text('');
    const personal=player.getComponent('minecraft:inventory').container;
    const bag=Array.from({length:personal.size},(_,i)=>({value:i,label:text('')}));
    const buttons=slots.map(slot=>({
      label:text(''),onClick:()=>click(slot.index),
    }));
    const name=item=>item?itemName(item)+(item.amount>1?' × '+item.amount:''):'Empty';
    const read=()=>resolve(dimension,pos);
    let displayed=[],pick,previous,active=true;
    function refresh(){
      // Capture both sources in one script turn before publishing any changes.
      const storage=read();
      const raw=resolve.owner(dimension,pos)?.getDynamicProperty('rw:data:rw_screen_values');
      const next=[...readItems(storage,storage.size),...readItems(personal,personal.size)];
      if(previous!==raw||!displayed.length){
        const values=raw?JSON.parse(raw):plan.display;
        const fields=(values.length===plan.display.length?values:plan.display).slice();
        for(const node of nodes)if(node.style)fields[node.index]=fields[node.index].slice(node.style);
        for(const update of updates)update(fields);
        previous=raw;
      }
      displayed=next;
      if(pick&&!sameStack(pick.item,displayed[pick.slot]))pick=undefined;
      for(const slot of slots){
        const index=slot.index;
        set(buttons[index].label,(pick?.slot===index?'› ':'')+labels[index]+'   '+name(displayed[index]));
      }
      for(const entry of bag)set(entry.label,(entry.value+1)+'   '+name(displayed[storage.size+entry.value]));
      set(selection,pick?'Selected   '+name(pick.item):'Choose a stack, then its destination');
      set(fixed,!pick||pick.item.amount<=1);
    }
    function click(slot){
      if(!active||!valid()||!Number.isInteger(slot)||slot<0||slot>=displayed.length)return;
      const storage=read();
      const current=slot<storage.size?storage.getItem(slot):personal.getItem(slot-storage.size);
      if(!sameStack(displayed[slot],current)){refresh();return;}
      if(!pick){
        if(!current||current.lockMode==='slot')return;
        pick={slot,item:current,amount:current.amount};
      }else if(slot===pick.slot)pick=undefined;
      else{
        const count=amount.getData();
        if(!Number.isInteger(count)||count<1||count>pick.item.amount)return;
        const request={...pick,amount:count,single:count===1};
        const result=moveSelection(storage,personal,player,request,slot,current);
        // A rejected destination leaves the client's in-progress split untouched.
        if(result===request)return;
        pick=result;
      }
      if(pick){
        const limit=Math.max(2,pick.item.amount);
        // The amount must be within bounds even between the two native writes.
        if(limit<maximum.getData()){
          set(amount,pick.amount);
          set(maximum,limit);
        }else{
          set(maximum,limit);
          set(amount,pick.amount);
        }
      }
      refresh();
    }
    form.dropdown('Inventory',choice,bag);
    form.button('Select or place in inventory',()=>{
      const slot=choice.getData();
      if(Number.isInteger(slot)&&slot>=0&&slot<personal.size)click(plan.size+slot);
    });
    form.label(selection);
    form.slider('Amount',amount,1,maximum,{step:1,disabled:fixed});
    form.divider();
    // Newer clients support up to three buttons per row.
    for(const y of [...new Set(slots.map(slot=>slot.y))].sort((a,b)=>a-b)){
      const row=slots.filter(slot=>slot.y===y).sort((a,b)=>a.x-b.x).map(slot=>buttons[slot.index]);
      while(row.length){
        if(typeof form.multiButtonRow==='function'&&row.length>1)form.multiButtonRow(row.splice(0,3));
        else{const button=row.shift();form.button(button.label,button.onClick);}
      }
    }
    for(const add of images)add();
    form.closeButton();
    refresh();
    const watch=system.runInterval(()=>{
      if(!active)return;
      try{
        if(valid()){refresh();return;}
        active=false;
        if(form.isShowing())form.close();
      }catch(error){
        active=false;
        console.warn('Rimeweave live container: '+error);
        if(form.isShowing())form.close();
      }
    },2);
    try{await form.show();}
    finally{active=false;system.clearRun(watch);}
  }
`;
