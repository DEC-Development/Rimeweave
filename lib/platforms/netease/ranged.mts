import type { Config } from "../../project/types.mts";
import type { ContentDefinitions } from "../../compiler/content.mts";
import { chargeTicks, projectileProfile } from "../../compiler/items/projectiles.mts";

export function neteaseRangedRuntime(c: Config, content: ContentDefinitions) {
  const plans = content.items.flatMap((item) => {
    if (!item.ranged && !item.throwable?.chargeTicks) return [];
    const ammo = item.ranged ? content.items.find((i) => i.id === item.ranged!.ammunition) : item;
    const projectile = projectileProfile(
      content.projectiles!.find((p) => p.id === ammo!.projectile)!,
    );
    return [
      [
        c.id + ":" + item.id,
        {
          kind: item.ranged?.kind ?? "throwable",
          ammo: c.id + ":" + ammo!.id,
          projectile: c.id + ":" + projectile.id,
          charge: chargeTicks(item),
          power: projectile.speed,
          gravity: projectile.gravity,
          damage: projectile.damage,
        },
      ],
    ];
  });
  if (!plans.length) return undefined;
  return `# -*- coding: utf-8 -*-
import json
import mod.server.extraServerApi as api

PLANS = dict(json.loads(${JSON.stringify(JSON.stringify(plans))}))
MARKER = "rimeweave:${c.id}:loaded:"

class RangedController(object):
    def __init__(self, system):
        self.factory = api.GetEngineCompFactory()
        self.pos = api.GetMinecraftEnum().ItemPosType
        self.creative = api.GetMinecraftEnum().GameType.Creative
        self.game = self.factory.CreateGame(api.GetLevelId())
        self.projectiles = self.factory.CreateProjectile(api.GetLevelId())
        system.ListenForEvent(api.GetEngineNamespace(), api.GetEngineSystemName(), "ItemReleaseUsingServerEvent", self, self.release)
        system.ListenForEvent(api.GetEngineNamespace(), api.GetEngineSystemName(), "ServerItemTryUseEvent", self, self.use)

    def identifier(self, item):
        return (item or {}).get("newItemName", "")

    def write(self, comp, slot, item):
        return bool(comp.SetPlayerAllItems({slot: item}).get(slot, False))

    def take_ammo(self, comp, player, plan, weapon_slot):
        if self.game.GetPlayerGameType(player) == self.creative:
            return ()
        slots = [weapon_slot] if plan["kind"] == "throwable" else [(self.pos.OFFHAND,0)] + [(self.pos.INVENTORY,i) for i in range(36)]
        for slot in slots:
            item = comp.GetPlayerItem(slot[0], slot[1], True)
            if self.identifier(item) != plan["ammo"] or item.get("count",0) <= 0:
                continue
            if slot[0] == self.pos.INVENTORY:
                ok = comp.SetInvItemNum(slot[1], item["count"]-1)
            else:
                updated = dict(item)
                updated["count"] -= 1
                ok = self.write(comp,slot,updated)
            if ok:
                return (slot,item)
            return None
        return None

    def restore(self, comp, consumed):
        if consumed:
            self.write(comp,consumed[0],consumed[1])

    def fire(self, player, plan, charge):
        result = self.projectiles.CreateProjectileEntity(player, plan["projectile"], {"power":plan["power"]*charge,"gravity":plan["gravity"],"damage":plan["damage"]})
        return result not in (None, "-1", -1, "")

    def wear(self, comp, player, slot):
        if self.game.GetPlayerGameType(player) == self.creative:
            return
        remaining = comp.GetItemDurability(slot[0],slot[1])
        if remaining <= 1:
            comp.SetInvItemNum(slot[1],0)
        else:
            comp.SetItemDurability(slot[0],slot[1],remaining-1)

    def release(self, args):
        item = args.get("itemDict")
        plan = PLANS.get(self.identifier(item))
        if plan is None or args.get("cancel"):
            return
        ticks = max(0,args.get("maxUseDuration",0)-args.get("durationLeft",0))
        power = min(1.0,float(ticks)/plan["charge"])
        if power <= 0 or (plan["kind"] == "crossbow" and power < 1.0):
            return
        player = args["playerId"]
        comp = self.factory.CreateItem(player)
        slot = (self.pos.INVENTORY,comp.GetSelectSlotId())
        weapon = comp.GetPlayerItem(slot[0],slot[1],True)
        if self.identifier(weapon) != self.identifier(item):
            return
        original_extra = weapon.get("extraId", "") or ""
        if plan["kind"] == "crossbow" and original_extra.startswith(MARKER):
            return
        args["changeItem"] = True
        consumed = self.take_ammo(comp,player,plan,slot)
        if consumed is None:
            return
        if plan["kind"] == "crossbow":
            loaded = dict(weapon)
            loaded["extraId"] = MARKER + original_extra
            if not self.write(comp,slot,loaded):
                self.restore(comp,consumed)
            return
        if not self.fire(player,plan,power):
            self.restore(comp,consumed)
            return
        if plan["kind"] != "throwable":
            self.wear(comp,player,slot)

    def use(self, args):
        plan = PLANS.get(self.identifier(args.get("itemDict")))
        if plan is None or plan["kind"] != "crossbow" or args.get("cancel"):
            return
        player = args["playerId"]
        comp = self.factory.CreateItem(player)
        slot = (self.pos.INVENTORY,comp.GetSelectSlotId())
        weapon = comp.GetPlayerItem(slot[0],slot[1],True)
        if self.identifier(weapon) != self.identifier(args.get("itemDict")):
            return
        extra = weapon.get("extraId", "") or ""
        if not extra.startswith(MARKER):
            return
        args["cancel"] = True
        unloaded = dict(weapon)
        unloaded["extraId"] = extra[len(MARKER):]
        if not self.write(comp,slot,unloaded):
            return
        if not self.fire(player,plan,1.0):
            self.write(comp,slot,weapon)
            return
        self.wear(comp,player,slot)
`;
}
