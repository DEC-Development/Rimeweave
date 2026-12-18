# -*- coding: utf-8 -*-
import io
import modsdk_host
class Name(object):
    def GetName(self): return "Tester"
class Msg(object):
    def NotifyOneMessage(self, player_id, message, color):
        output.append((player_id, message))
class Command(object):
    def SetCommand(self, command, player_id, show):
        output.append((player_id, command))
class Api(object):
    def GetPlayerList(self): return ["id1"]
    def GetLevelId(self): return "level"
    def GetEngineCompFactory(self): return self
    def CreateName(self, player_id): return Name()
    def CreateMsg(self, player_id): return Msg()
    def CreateCommand(self, level_id): return Command()
output=[]
with io.open('research/netease-runtime/sample.generated.js', encoding='utf-8') as f:
    runtime=modsdk_host.ModSdkHost(Api(),f.read())
for i in range(4): runtime.tick()
assert output==[("id1","hello Tester 1"),("id1","hello Tester 2"),("id1","round complete")],output
runtime.getPlayers()[0].runCommand('say hello')
assert output[-1]==('id1','/say hello')
print('Simulated ModSDK adapter: PASS')
