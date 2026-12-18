# -*- coding: utf-8 -*-
# Experimental adapter. Supply ModSDK's serverApi and call tick from the server system.
# This file has only been tested with the fake API in test_modsdk.py.
from host import start

class Player(object):
    def __init__(self, api, player_id):
        self.api = api
        self.id = player_id
        self.name = api.GetEngineCompFactory().CreateName(player_id).GetName()
    def sendMessage(self, message):
        self.api.GetEngineCompFactory().CreateMsg(self.id).NotifyOneMessage(self.id, message, "")
    def runCommand(self, command):
        if not command.startswith("/"):
            command = "/" + command
        self.api.GetEngineCompFactory().CreateCommand(self.api.GetLevelId()).SetCommand(command, self.id, False)

class ModSdkHost(object):
    def __init__(self, api, source):
        self.api = api
        self.ticks = 0
        self.jobs = []
        self.context = start(self, source)
    def getPlayers(self):
        return [Player(self.api, player_id) for player_id in self.api.GetPlayerList()]
    def sendMessage(self, message):
        for player in self.getPlayers():
            player.sendMessage(message)
    def runInterval(self, callback, ticks):
        ticks = int(ticks)
        if ticks < 1:
            raise ValueError("ticks must be positive")
        self.jobs.append((callback, ticks))
    def tick(self):
        self.ticks += 1
        for callback, interval in self.jobs[:]:
            if self.ticks % interval == 0:
                callback()
