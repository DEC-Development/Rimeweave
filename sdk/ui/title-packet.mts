import type { HudState } from "./index.mts";
import { progressLevel, valueOf, type HudLayout, type HudPrimitive } from "./layout.mts";

/** The fixed-width title protocol shared by Bedrock and NetEase. */
export const titlePacket = {
  prefix: "rw:",
  visible: "Y",
  hidden: "N",
  textBytes: 48,
  lengthPrefix: "_",
  lengthPadding: "x",
  lengthDigits: 2,
  textMarker: "r",
  progressBase: 65,
  ratioBytes: 4,
  maxBytes: 1024,
  stayTicks: 40,
} as const;

export const textHeaderBytes = titlePacket.lengthPrefix.length + titlePacket.lengthDigits;
export const textSlotBytes =
  textHeaderBytes + titlePacket.textMarker.length + titlePacket.textBytes;

export function titlePrefix(namespace: string): string {
  return titlePacket.prefix + namespace + ":";
}

export function titleHeader(namespace: string, hudId: string): string {
  return titlePrefix(namespace) + hudId + "|";
}

export function hideTitle(namespace: string): string {
  return titlePrefix(namespace) + "hide";
}

export function hasTitleTextSlot(
  layout: HudLayout,
  primitive: Extract<HudPrimitive, { kind: "text" }>,
) {
  return layout.composed || typeof primitive.text === "object";
}

export function utf8Length(text: string): number {
  let bytes = 0;
  for (const char of text) {
    const code = char.codePointAt(0)!;
    bytes += code < 128 ? 1 : code < 2048 ? 2 : code < 65536 ? 3 : 4;
  }
  return bytes;
}

function encodeText(value: string): string {
  for (const char of value) {
    const code = char.codePointAt(0)!;
    if (code < 32 || code === 127 || code === 167 || code > 0xffff)
      throw Error(
        "Bedrock dynamic HUD text must use printable BMP characters without formatting codes",
      );
  }
  const length = utf8Length(value);
  if (length > titlePacket.textBytes)
    throw Error("Bedrock dynamic HUD text exceeds " + titlePacket.textBytes + " UTF-8 bytes");
  // Keep a non-numeric prefix until the renderer turns it into the Minecraft §r reset code.
  return (
    titlePacket.lengthPrefix +
    String(length + titlePacket.textMarker.length).padStart(
      titlePacket.lengthDigits,
      titlePacket.lengthPadding,
    ) +
    titlePacket.textMarker +
    value +
    " ".repeat(titlePacket.textBytes - length)
  );
}

export function encodeHud(namespace: string, layout: HudLayout, state: HudState): string {
  let data = titleHeader(namespace, layout.id);
  for (const p of layout.primitives) {
    data += p.visible.every((v) => valueOf<boolean>(v, state))
      ? titlePacket.visible
      : titlePacket.hidden;
    // Keep the numeric payload fixed width, with a non-numeric prefix for native string slicing.
    if (p.clip) data += "_" + (100 + Math.round(100 * (1 - p.clip.fraction)));
    if (p.opacity !== undefined) data += "_" + (100 + Math.round(100 * p.opacity));
    if (p.kind === "text" && hasTitleTextSlot(layout, p)) {
      data += encodeText(p.prefix + String(valueOf(p.text, state)) + p.suffix);
    }
    if (p.kind === "progress")
      data += String.fromCharCode(titlePacket.progressBase + progressLevel(p, state));
  }
  if (utf8Length(data) > titlePacket.maxBytes)
    throw Error(`HUD title payload exceeds ${titlePacket.maxBytes} UTF-8 bytes: ${layout.id}`);
  return data;
}
