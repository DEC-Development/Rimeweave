import type { Config } from "../../../project/types.mts";
import type { HudDefinition } from "../../../../sdk/ui/index.mts";
import { layoutHud, progressSteps } from "../../../../sdk/ui/layout.mts";
import { hideTitle, titlePacket, titlePrefix } from "../../../../sdk/ui/title-packet.mts";

/** NetEase's embedded Python mod can drive the same compiled HUD without a JS engine. */
export function neteaseHud(c: Config, huds: HudDefinition[]): string {
  const definitions = Object.fromEntries(
    huds.map((hud) => [hud.id, { state: hud.state, layout: layoutHud(hud) }]),
  );
  return `# -*- coding: utf-8 -*-
import json
import math
import mod.server.extraServerApi as api

DEFINITIONS = json.loads(${JSON.stringify(JSON.stringify(definitions))})

def value_of(value, state):
    return state[value["field"]] if isinstance(value, dict) else value

def text_value(value):
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    return unicode(value)

def encode(hud_id, state):
    layout = DEFINITIONS[hud_id]["layout"]
    parts = [u"${titlePrefix(c.id)}" + hud_id + u"|"]
    for node in layout["primitives"]:
        parts.append(u"${titlePacket.visible}" if all(value_of(v, state) for v in node["visible"]) else u"${titlePacket.hidden}")
        if "clip" in node:
            parts.append(u"_%d" % (100 + int(math.floor((1 - node["clip"]["fraction"]) * 100 + 0.5))))
        if "opacity" in node:
            parts.append(u"_%d" % (100 + int(math.floor(node["opacity"] * 100 + 0.5))))
        if node["kind"] == "text" and (layout.get("composed") or isinstance(node["text"], dict)):
            value = node["prefix"] + text_value(value_of(node["text"], state)) + node["suffix"]
            if any(ord(ch) < 32 or ord(ch) in (127,167) or ord(ch) > 65535 for ch in value):
                raise ValueError("Unsupported HUD text character")
            length = len(value.encode("utf-8"))
            if length > ${titlePacket.textBytes}:
                raise ValueError("HUD text exceeds byte limit")
            parts.append(u"${titlePacket.lengthPrefix}" + unicode(length + ${titlePacket.textMarker.length}).rjust(${titlePacket.lengthDigits}, u"${titlePacket.lengthPadding}") + u"${titlePacket.textMarker}" + value + (u" " * (${titlePacket.textBytes} - length)))
        elif node["kind"] == "progress":
            maximum = value_of(node["max"], state)
            progress = value_of(node["value"], state)
            ratio = max(0.0, min(1.0, float(progress) / maximum)) if maximum > 0 else 0
            parts.append(unichr(${titlePacket.progressBase} + int(math.floor(ratio * ${progressSteps} + 0.5))))
    wire = u"".join(parts)
    if len(wire.encode("utf-8")) > ${titlePacket.maxBytes}:
        raise ValueError("HUD payload exceeds byte limit")
    return wire

class HudController(object):
    def __init__(self):
        self.active = {}
        self.command = api.GetEngineCompFactory().CreateCommand(api.GetLevelId())

    def _send(self, player, wire):
        self.command.SetCommand("/titleraw @s times 0 ${titlePacket.stayTicks} 0", player)
        command = "/titleraw @s title " + json.dumps({"rawtext": [{"text": wire}]}, ensure_ascii=True)
        self.command.SetCommand(command, player)

    def _set(self, player, hud_id, state, patch):
        state = dict(state)
        if patch and DEFINITIONS[hud_id]["layout"].get("composed"):
            raise ValueError("Composed HUD state is evaluated by TypeScript rules; dynamic Python updates require a data HUD")
        defaults = DEFINITIONS[hud_id]["state"]
        for key, value in patch.items():
            if key not in defaults:
                raise ValueError("Unknown HUD state: " + key)
            old = defaults[key]
            valid = (type(old) == bool and type(value) == bool) or (isinstance(old, basestring) and isinstance(value, basestring)) or (type(old) in (int, long, float) and type(value) in (int, long, float) and not math.isnan(value) and not math.isinf(value))
            if not valid:
                raise ValueError("Invalid HUD state: " + key)
            state[key] = value
        wire = encode(hud_id, state)
        self._send(player, wire)
        self.active[player] = (hud_id, state, wire)

    def show(self, player, hud_id, state=None):
        self._set(player, hud_id, DEFINITIONS[hud_id]["state"], state or {})

    def update(self, player, hud_id, state):
        current = self.active.get(player)
        if not current or current[0] != hud_id:
            raise ValueError("HUD is not active")
        self._set(player, hud_id, current[1], state)

    def hide(self, player):
        if self.active.pop(player, None):
            self._send(player, u"${hideTitle(c.id)}")

    def tick(self):
        online = set(api.GetPlayerList())
        for player, current in list(self.active.items()):
            if player in online:
                self._send(player, current[2])
            else:
                del self.active[player]
`;
}
