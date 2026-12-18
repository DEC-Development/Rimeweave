# -*- coding: utf-8 -*-
"""Python 2.7 smoke test; the host is simulated, not the game."""
from __future__ import print_function
import ctypes
import io
import json
import os
import sys

CALL = ctypes.CFUNCTYPE(ctypes.c_int, ctypes.c_char_p, ctypes.c_char_p, ctypes.c_void_p, ctypes.c_int)
messages = []

class FakeName(object):
    def GetName(self): return "Alice"
class FakeMsg(object):
    def NotifyOneMessage(self, player_id, message, color): messages.append((player_id, message))
class FakeCommand(object):
    def SetCommand(self, command, player_id, show): messages.append((player_id, command))
class FakeModApi(object):
    def GetPlayerList(self): return ["one"]
    def GetLevelId(self): return "level"
    def GetEngineCompFactory(self): return self
    def CreateName(self, player_id): return FakeName()
    def CreateMsg(self, player_id): return FakeMsg()
    def CreateCommand(self, level): return FakeCommand()
api = FakeModApi()

def host(op, payload, out, size):
    try:
        arg = json.loads(payload.decode("utf-8"))
        factory = api.GetEngineCompFactory()
        if op == b"players": result = [{"id": pid, "name": factory.CreateName(pid).GetName()} for pid in api.GetPlayerList()]
        elif op == b"message": factory.CreateMsg(arg["id"]).NotifyOneMessage(arg["id"], arg["message"], ""); result = None
        elif op == b"broadcast":
            for pid in api.GetPlayerList(): factory.CreateMsg(pid).NotifyOneMessage(pid, arg["message"], "")
            result = None
        elif op == b"command":
            command = arg["command"]
            if not command.startswith("/"): command = "/" + command
            factory.CreateCommand(api.GetLevelId()).SetCommand(command, arg["id"], False); result = None
        else: raise ValueError("unsupported host operation")
        encoded = json.dumps(result, ensure_ascii=False).encode("utf-8") + b"\0"
        if len(encoded) > size: return -1
        ctypes.memmove(out, encoded, len(encoded)); return 0
    except Exception as e:
        print("host error:", e); return -1

dll = ctypes.CDLL(sys.argv[1])
dll.rime_open.argtypes = [CALL]; dll.rime_open.restype = ctypes.c_void_p
dll.rime_eval.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_char_p, ctypes.c_int]; dll.rime_eval.restype = ctypes.c_int
dll.rime_close.argtypes = [ctypes.c_void_p]
callback = CALL(host); context = dll.rime_open(callback)
if not context: raise RuntimeError("cannot create QuickJS context")
def evaluate(script):
    error = ctypes.create_string_buffer(4096)
    if dll.rime_eval(context, script.encode("utf-8"), error, len(error)):
        raise RuntimeError(error.value)
try:
    with io.open(os.path.join(os.path.dirname(__file__), "bootstrap.js"), encoding="utf-8") as f: evaluate(f.read())
    with io.open(sys.argv[2], encoding="utf-8") as f: evaluate(f.read())
    for i in range(4): evaluate(u"__rimeweaveTick()")
    assert messages == [("one", "hello Alice 1"), ("one", "hello Alice 2"), ("one", "done"), ("one", "/say hello")], messages
    try: evaluate(u"throw Error('expected failure')")
    except RuntimeError as e: assert "expected failure" in str(e)
    else: raise AssertionError("JS exception was lost")
    print("QuickJS Python 2.7 and simulated host: PASS")
finally:
    dll.rime_close(context)
