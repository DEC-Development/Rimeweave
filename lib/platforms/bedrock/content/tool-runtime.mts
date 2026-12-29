import type { Config } from "../../../project/types.mts";
import type { ContentDefinitions } from "../../../compiler/content.mts";
import { toolProfile } from "../../../compiler/tools/tool-profile.mts";

export function bedrockWearPlans(c: Config, content: ContentDefinitions) {
  return content.items.flatMap((item) => {
    const tool = toolProfile(item);
    return tool
      ? [
          {
            id: c.id + ":" + item.id,
            component: c.id + ":rw_wear_" + item.id,
            onHit: tool.onHit,
            onMine: tool.onMine,
          },
        ]
      : [];
  });
}

/** Native Script API helpers shared by rules and full runtime builds. */
export const bedrockWearSource = `
function heldSlot(player,hand){
  return player?.getComponent("minecraft:equippable")?.getEquipmentSlot(hand==="offhand"?"Offhand":"Mainhand");
}
function durabilitySnapshot(stack){
  if(!stack)return undefined;
  const durability=stack.getComponent?.("minecraft:durability");
  return durability?{max:durability.maxDurability,remaining:durability.maxDurability-durability.damage}:undefined;
}
function toolItemSnapshot(stack){
  if(!stack)return undefined;
  const durability=durabilitySnapshot(stack);
  return {typeId:stack.typeId,count:stack.amount,...(durability?{durability}:{})};
}
function modifyHeldDurability(player,hand,amount,repair,cause,notify,expectedId,expectedDamage){
  const slot=heldSlot(player,hand),stack=slot?.getItem();
  if(!stack||stack.typeId!==expectedId&&expectedId!==undefined)return 0;
  const durability=stack.getComponent("minecraft:durability");
  if(!durability||expectedDamage!==undefined&&durability.damage!==expectedDamage)return 0;
  const max=durability.maxDurability,previous=max-durability.damage;
  let actual=0;
  if(repair)actual=Math.min(amount,durability.damage);
  else{
    if(["creative","spectator"].includes(player.getGameMode().toLowerCase()))return 0;
    const enchantable=stack.getComponent("minecraft:enchantable");
    const unbreaking=Math.min(3,enchantable?.getEnchantment("unbreaking")?.level??0);
    const chance=durability.getDamageChance(unbreaking)/100;
    for(let i=0;i<amount&&actual<previous;i++)if(Math.random()<chance)actual++;
  }
  if(!actual)return 0;
  const remaining=repair?previous+actual:previous-actual;
  if(remaining===0){slot.setItem(undefined);player.playSound("random.break");}
  else{durability.damage=max-remaining;slot.setItem(stack);}
  const data={player:{id:player.id,name:player.name},item:{typeId:stack.typeId,count:remaining===0?0:stack.amount,durability:{max,remaining}},previousRemaining:previous,remaining,maxDurability:max,cause};
  notify(stack.typeId,"onDurabilityChange",data);
  if(remaining===0)notify(stack.typeId,"onBreak",data);
  if(repair)notify(stack.typeId,"onRepair",data);
  return actual;
}
function installToolWear(world,system,plans,notify){
  if(!plans.length)return;
  (world.beforeEvents.worldInitialize??system.beforeEvents.startup).subscribe(event=>{
    for(const plan of plans){
      const wear=(actor,stack,cost,cause)=>{
        if(actor?.typeId!=="minecraft:player"||!stack||stack.typeId!==plan.id||!cost)return;
        const damage=stack.getComponent("minecraft:durability")?.damage;
        if(damage===undefined)return;
        modifyHeldDurability(actor,"mainhand",cost,false,cause,notify,plan.id,damage);
      };
      event.itemComponentRegistry.registerCustomComponent(plan.component,{
        // The engine normally spends durability on hits but does not spend it when custom diggers mine.
        // Suppress that built-in hit cost because the shared handler applies the configured cost once.
        onBeforeDurabilityDamage(e){e.durabilityDamage=0;},
        onHitEntity(e){if(e.hadEffect)wear(e.attackingEntity,e.itemStack,plan.onHit,"attack");},
        onMineBlock(e){wear(e.source,e.itemStack,plan.onMine,"mine");}
      });
    }
  });
}
`;
