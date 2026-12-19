import type { HudDefinition } from "../../../sdk/ui/index.mts";
import { neteaseRangedRuntime, neteaseRangedClient } from "./ranged.mts";
import { neteaseStatusRuntime } from "./status.mts";
import type { ContentDefinitions } from "../../compiler/content.mts";
import { neteaseContainerRuntime } from "./storage.mts";
import { neteaseHud } from "./hud.mts";
import type { Config } from "../../project/types.mts";
import type { Files } from "../../build/artifacts.mts";
export function scripts(c: Config, timers: { interval: number; fn: string }[], huds:HudDefinition[]=[],content:ContentDefinitions={blocks:[],items:[]}): Files {
  const ranged=neteaseRangedRuntime(c,content);
  const rangedClient=neteaseRangedClient(c,content);
  const status=neteaseStatusRuntime(c,content);
  const containers=neteaseContainerRuntime(c,content);
  const pkg = "rimeweave_" + c.id;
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
${rangedClient?`        import mod.client.extraClientApi as api
        api.RegisterSystem("${c.id}", "RangedClient", "${pkg}.ranged_client.RangedClient")`:"        pass"}

    @Mod.DestroyClient()
    def destroy_client(self):
        pass
`;
  const server = `# -*- coding: utf-8 -*-
import mod.server.extraServerApi as api
${huds.length?"from .hud import HudController":""}
${ranged?"from .ranged import RangedController":""}
${status?"from .status import StatusController":""}
${containers?"from .containers import ContainerController":""}

TIMERS = ${JSON.stringify(timers.map((t) => [t.interval, "/function " + t.fn]))}

class Rules(api.GetServerSystemCls()):
    def __init__(self, namespace, systemName):
        super(Rules, self).__init__(namespace, systemName)
        self.ticks = 0
${ranged?"        self.ranged = RangedController(self)":""}
${status?"        self.status = StatusController(self)":""}
${containers?"        self.containers = ContainerController(self)":""}
${huds.length?"        self.hud = HudController()":""}
        self.command = api.GetEngineCompFactory().CreateCommand(api.GetLevelId())

    def Update(self):
        self.ticks += 1
${rangedClient?"        if self.ticks % 5 == 0:\n            self.ranged.publish_appearance()":""}
${status?"        if self.ticks % 5 == 0:\n            self.status.tick()":""}
${huds.length?"        if self.ticks % 20 == 0:\n            self.hud.tick()":""}
        for interval, command in TIMERS:
            if self.ticks % interval == 0:
                self.command.SetCommand(command)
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
