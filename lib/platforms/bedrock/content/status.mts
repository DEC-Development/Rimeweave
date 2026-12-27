/** Stable Script API operations: native movement, health read and per-item dynamic enchant data. */
export const bedrockStatusOperations = `
function nativeStatusOperation(op,a){
  if(op==='status.tick')return nativeWorld.getAbsoluteTime();
  const entity=nativeEntity(a.id);
  if(op.startsWith('attribute.')){
    const component=a.attribute==='movementSpeed'?'minecraft:movement':a.attribute==='maxHealth'?'minecraft:health':undefined;
    const attr=component?entity.getComponent(component):undefined;if(!attr)return null;
    if(op==='attribute.get'){const value=a.attribute==='maxHealth'?attr.effectiveMax:attr.currentValue;return {base:value,value,writable:a.attribute==='movementSpeed'};}
    if(op==='attribute.write'&&a.attribute==='movementSpeed')return attr.setCurrentValue(a.value);
    throw Error('Native attribute is read-only: '+a.attribute);
  }
  if(op.startsWith('enchantment.')){
    const names={mainhand:'Mainhand',offhand:'Offhand',head:'Head',chest:'Chest',legs:'Legs',feet:'Feet'};
    const slot=entity.getComponent('minecraft:equippable')?.getEquipmentSlot(names[a.slot]),stack=slot?.getItem();if(!stack)return op==='enchantment.list'?null:false;
    const property="__RIMEWEAVE_MOD_ID__"+':enchantments';
    const encoded=stack.getDynamicProperty(property),custom=typeof encoded==='string'?JSON.parse(encoded):{};
    if(op==='enchantment.list'){
      const vanilla=stack.getComponent('minecraft:enchantable')?.getEnchantments?.()??[];
      return {itemId:stack.typeId,levels:[...vanilla.map(e=>({id:e.type.id.includes(':')?e.type.id:'minecraft:'+e.type.id,level:e.level})),...Object.entries(custom).map(([id,value])=>({id,level:value.level}))]};
    }
    if(stack.maxAmount!==1)return false;
    const old=custom[a.typeId],lore=stack.getLore();
    const line=value=>'§7'+value.name+' '+value.level;
    if(old){const index=lore.indexOf(line(old));if(index>=0)lore.splice(index,1);}
    if(a.level){const next={name:a.displayName,level:a.level};custom[a.typeId]=next;lore.push(line(next));}else delete custom[a.typeId];
    if(lore.length>20||lore.some(l=>l.length>50))return false;
    stack.setLore(lore);stack.setDynamicProperty(property,Object.keys(custom).length?JSON.stringify(custom):undefined);slot.setItem(stack);return true;
  }
  throw Error('Unknown native status operation: '+op);
}
`;
