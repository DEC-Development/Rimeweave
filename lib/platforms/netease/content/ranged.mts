import type { Config } from "../../../project/types.mts";
import type { ContentDefinitions } from "../../../compiler/content.mts";
import { ammunitionProfiles, chargeTicks } from "../../../compiler/items/projectiles.mts";

export function neteaseRangedRuntime(c: Config, content: ContentDefinitions) {
  const plans = content.items.flatMap((item) => {
    if (!item.ranged && !item.throwable?.chargeTicks) return [];
    return [
      [
        c.id + ":" + item.id,
        {
          kind: item.ranged?.kind ?? "throwable",
          ammunition: ammunitionProfiles(c.id, content, item),
          charge: chargeTicks(item),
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
try:
    STRING_TYPES = (basestring,)
except NameError:
    STRING_TYPES = (str,)

class RangedController(object):
    def __init__(self, system):
        self.factory = api.GetEngineCompFactory()
        self.system = system
        self.appearance_state = None
        self.appearance_ticks = 0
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
        creative = self.game.GetPlayerGameType(player) == self.creative
        profiles = dict((profile["item"], profile) for profile in plan["ammunition"])
        slots = [weapon_slot] if plan["kind"] == "throwable" else [(self.pos.OFFHAND,0)] + [(self.pos.INVENTORY,i) for i in range(36)]
        candidates = []
        for slot in slots:
            item = comp.GetPlayerItem(slot[0], slot[1], True)
            profile = profiles.get(self.identifier(item))
            if profile and item.get("count",0) > 0:
                candidates.append((slot, item, profile))
        order = dict((profile["item"], index) for index, profile in enumerate(plan["ammunition"]))
        candidates.sort(key=lambda entry: (-1 if entry[0][0] == self.pos.OFFHAND else order[entry[2]["item"]], entry[0][1]))
        for slot, item, profile in candidates:
            if creative:
                return (None, None, profile)
            if slot[0] == self.pos.INVENTORY:
                ok = comp.SetInvItemNum(slot[1], item["count"]-1)
            else:
                updated = dict(item)
                updated["count"] -= 1
                ok = self.write(comp,slot,updated)
            if ok:
                return (slot,item,profile)
            return None
        if creative:
            return (None,None,plan["ammunition"][0])
        return None

    def restore(self, comp, consumed):
        if consumed and consumed[0] is not None:
            self.write(comp,consumed[0],consumed[1])

    def fire(self, player, profile, charge):
        params = {"power":profile["speed"]*charge}
        result = self.projectiles.CreateProjectileEntity(player, profile["projectile"], params)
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
            loaded["extraId"] = MARKER + json.dumps([consumed[2]["item"],original_extra],separators=(",",":"))
            if not self.write(comp,slot,loaded):
                self.restore(comp,consumed)
            return
        if not self.fire(player,consumed[2],power):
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
        encoded = extra[len(MARKER):]
        try:
            payload = json.loads(encoded)
            if not isinstance(payload, list) or len(payload) != 2:
                raise ValueError("legacy marker")
            ammo_id, original_extra = payload
            if not isinstance(original_extra, STRING_TYPES):
                return
        except (ValueError, TypeError):
            ammo_id, original_extra = plan["ammunition"][0]["item"], encoded
        profile = next((value for value in plan["ammunition"] if value["item"] == ammo_id), None)
        if profile is None:
            return
        unloaded = dict(weapon)
        unloaded["extraId"] = original_extra
        if not self.write(comp,slot,unloaded):
            return
        if not self.fire(player,profile,1.0):
            self.write(comp,slot,weapon)
            return
        self.wear(comp,player,slot)

    def publish_appearance(self):
        states = {}
        for player in api.GetPlayerList():
            item = self.factory.CreateItem(player).GetPlayerItem(self.pos.CARRIED,0,True)
            plan = PLANS.get(self.identifier(item))
            states[player] = 1.0 if plan and plan["kind"] == "crossbow" and ((item or {}).get("extraId") or "").startswith(MARKER) else 0.0
        self.appearance_ticks += 1
        if states != self.appearance_state or self.appearance_ticks % 4 == 0:
            self.appearance_state = states
            self.system.BroadcastToAllClient("RangedAppearance", {"states":states})
`;
}

export function neteaseRangedClient(c: Config, content: ContentDefinitions) {
  if (!content.items.some((i) => i.ranged?.kind === "crossbow" && i.ranged.appearance?.loaded))
    return undefined;
  return `# -*- coding: utf-8 -*-
import mod.client.extraClientApi as api
QUERY = "query.mod.rw_${c.id}_loaded"

class RangedClient(api.GetClientSystemCls()):
    def __init__(self, namespace, systemName):
        super(RangedClient,self).__init__(namespace,systemName)
        self.factory = api.GetEngineCompFactory()
        self.factory.CreateQueryVariable(api.GetLevelId()).Register(QUERY,0.0)
        self.ListenForEvent("${c.id}","Rules","RangedAppearance",self,self.appearance)

    def appearance(self,event):
        for player,value in event["states"].items():
            comp = self.factory.CreateQueryVariable(player)
            if comp:
                comp.Set(QUERY,value)
`;
}
