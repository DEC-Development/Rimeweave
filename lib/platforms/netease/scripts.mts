import type { Config } from "../../project/types.mts";
import type { Files } from "../../build/artifacts.mts";
export function scripts(c: Config, timers: { interval: number; fn: string }[]): Files {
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
        pass

    @Mod.DestroyClient()
    def destroy_client(self):
        pass
`;
  const server = `# -*- coding: utf-8 -*-
import mod.server.extraServerApi as api

TIMERS = ${JSON.stringify(timers.map((t) => [t.interval, "/function " + t.fn]))}

class Rules(api.GetServerSystemCls()):
    def __init__(self, namespace, systemName):
        super(Rules, self).__init__(namespace, systemName)
        self.ticks = 0
        self.command = api.GetEngineCompFactory().CreateCommand(api.GetLevelId())

    def Update(self):
        self.ticks += 1
        for interval, command in TIMERS:
            if self.ticks % interval == 0:
                self.command.SetCommand(command)
`;
  return {
    [pkg + "/__init__.py"]: "",
    [pkg + "/modMain.py"]: binding,
    [pkg + "/server.py"]: server,
  };
}
