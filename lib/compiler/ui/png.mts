import { zlibSync } from "fflate";
import type { Color } from "../../../sdk/ui/index.mts";
export function solidTexture(color: Color): Uint8Array {
  const rgba = Buffer.from(color.slice(1) + (color.length === 7 ? "ff" : ""), "hex");
  function chunk(name: string, data: Uint8Array) {
    const type = Buffer.from(name),
      body = Buffer.concat([type, data]);
    let crc = 0xffffffff;
    for (const byte of body) {
      crc ^= byte;
      for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    const length = Buffer.alloc(4),
      checksum = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    checksum.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
    return Buffer.concat([length, body, checksum]);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(1, 0);
  header.writeUInt32BE(1, 4);
  header[8] = 8;
  header[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", zlibSync(Buffer.concat([Buffer.from([0]), rgba]))),
    chunk("IEND", new Uint8Array()),
  ]);
}
