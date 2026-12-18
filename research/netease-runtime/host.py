# -*- coding: utf-8 -*-
# This host uses simulated players and can run on ordinary Python 2.7.
import io
import os
import js2py

class Player(object):
    def __init__(self, player_id, name, output):
        self.id, self.name, self.output = player_id, name, output
    def sendMessage(self, message):
        self.output.append((self.id, message))
    def runCommand(self, command):
        self.output.append((self.id, "command: " + command))

class Host(object):
    def __init__(self):
        self.ticks = 0
        self.jobs = []
        self.output = []
        self.players = [Player("1", "Alice", self.output), Player("2", "Bob", self.output)]
    def getPlayers(self):
        return self.players
    def sendMessage(self, message):
        for player in self.players:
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

def start(host, source):
    context = js2py.EvalJs({"__rime_host": host})
    context.execute(source)
    return context

if __name__ == "__main__":
    path = os.path.join(os.path.dirname(__file__), "sample.generated.js")
    with io.open(path, "r", encoding="utf-8") as source:
        program = source.read()
    host = Host()
    context = start(host, program)
    for i in range(4):
        host.tick()
    expected = [("1", "hello Alice 1"), ("2", "hello Bob 1"),
                ("1", "hello Alice 2"), ("2", "hello Bob 2"),
                ("1", "round complete"), ("2", "round complete")]
    assert host.output == expected, repr(host.output)
    print("Python 2 JavaScript runtime and simulated bridge: PASS")
