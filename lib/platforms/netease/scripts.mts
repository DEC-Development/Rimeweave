import type { HudDefinition } from "../../../sdk/ui/index.mts";
import { neteaseRangedRuntime, neteaseRangedClient } from "./content/ranged.mts";
import { neteaseStatusRuntime } from "./content/status.mts";
import type { ContentDefinitions } from "../../compiler/content.mts";
import { neteaseContainerRuntime } from "./ui/storage.mts";
import { neteaseHud } from "./ui/hud.mts";
import type { Config } from "../../project/types.mts";
import type { Files } from "../../build/artifacts.mts";
export function scripts(
  c: Config,
  timers: readonly { interval: number; fn: string }[],
  itemUses: readonly { item: string; fn: string }[],
  huds: HudDefinition[],
  content: ContentDefinitions,
): Files {
  const ranged=neteaseRangedRuntime(c,content);
  const rangedClient=neteaseRangedClient(c,content);
  const status=neteaseStatusRuntime(c,content);
  const containers=neteaseContainerRuntime(c,content);
  const byItem = Object.fromEntries(itemUses.map(({item,fn}) => [item, "/function " + c.id + "/" + fn]));
  const screenIds = content.screens?.map(plan => plan.id) ?? [];
  const pkg = "rimeweave_" + c.id;
  const clients = [
    ...(rangedClient ? [{ name: "RangedClient", module: "ranged_client" }] : []),
    ...(content.screens?.length ? [{ name: "ScreenClient", module: "screens" }] : []),
  ];
  const binding = `# -*- coding: utf-8 -*-
from mod.common.mod import Mod

@Mod.Binding(name="${c.id}", version="${c.version}")
class Main(object):
    @Mod.InitServer()
    def init_server(self):
        import mod.server.extraServerApi as api
        api.RegisterSystem("${c.id}", "Rules", "${pkg}.server.Rules")

    @Mod.DestroyServer()
    def destroy_server(self):
        pass

    @Mod.InitClient()
    def init_client(self):
${clients.length?`        import mod.client.extraClientApi as api
${clients.map(({name,module})=>`        api.RegisterSystem("${c.id}", "${name}", "${pkg}.${module}.${name}")`).join("\n")}`:"        pass"}

    @Mod.DestroyClient()
    def destroy_client(self):
        pass
`;
  const server = `# -*- coding: utf-8 -*-
import mod.server.extraServerApi as api
${content.dimensions?.length?"from .worldgen import Worldgen":""}
${huds.length?"from .hud import HudController":""}
${ranged?"from .ranged import RangedController":""}
${status?"from .status import StatusController":""}
${containers?"from .containers import ContainerController":""}

TIMERS = ${JSON.stringify(timers.map((t) => [t.interval, "/function " + t.fn]))}
${itemUses.length ? `USE_ON_BLOCK = ${JSON.stringify(byItem)}\n` : ""}
class Rules(api.GetServerSystemCls()):
    def __init__(self, namespace, systemName):
        super(Rules, self).__init__(namespace, systemName)
        self.ticks = 0
${content.dimensions?.length?"        self.worldgen = Worldgen()":""}
${ranged?"        self.ranged = RangedController(self)":""}
${status?"        self.status = StatusController(self)":""}
${containers?"        self.containers = ContainerController(self)":""}
${huds.length?"        self.hud = HudController()":""}
        self.command = api.GetEngineCompFactory().CreateCommand(api.GetLevelId())
${itemUses.length ? `        self.ListenForEvent(api.GetEngineNamespace(),api.GetEngineSystemName(),"ServerItemUseOnEvent",self,self.use_on_block)

    def use_on_block(self, event):
        player = event.get("entityId")
        if not player or event.get("ret"):
            return
        item = event.get("itemDict") or {}
        command = USE_ON_BLOCK.get(item.get("newItemName") or item.get("itemName"))
        if command:
            self.command.SetCommand(command, player)
` : ""}

    def Update(self):
        self.ticks += 1
${content.dimensions?.length?"        self.worldgen.update()":""}
${rangedClient?"        if self.ticks % 5 == 0:\n            self.ranged.publish_appearance()":""}
${status?"        if self.ticks % 5 == 0:\n            self.status.tick()":""}
${huds.length?"        if self.ticks % 20 == 0:\n            self.hud.tick()":""}
        for interval, command in TIMERS:
            if self.ticks % interval == 0:
                self.command.SetCommand(command)
${screenIds.length ? `        for player in api.GetPlayerList():
            tags = api.GetEngineCompFactory().CreateTag(player)
            for screen in ${JSON.stringify(screenIds)}:
                tag = "${c.id}.screen." + screen
                if tags.EntityHasTag(tag) and tags.RemoveEntityTag(tag):
                    self.NotifyToClient(player,"OpenScreen",{"id":screen})
                    break
` : ""}
`;
  return {
    [pkg + "/__init__.py"]: "",
    [pkg + "/modMain.py"]: binding,
    [pkg + "/server.py"]: server,
    ...(ranged?{[pkg+"/ranged.py"]:ranged}:{}),
    ...(rangedClient?{[pkg+"/ranged_client.py"]:rangedClient}:{}),
    ...(status?{[pkg+"/status.py"]:status}:{}),
    ...(containers?{[pkg+"/containers.py"]:containers}:{}),
    ...(huds.length?{[pkg+"/hud.py"]:neteaseHud(c,huds)}:{}),
  };
}
