import { gzipSync } from "node:zlib";
import { type Compound, type Tag, int, str, obj, list, compound } from "./nbt-tags.mts";

// Landmark slicing consumes the two large index lists directly as little-endian ints.
export function readBedrock(data: Buffer, blockIndices?: Buffer[]): Compound {
  let offset = 0;
  const take = (length: number) => {
    if (length < 0 || length > data.length - offset) throw Error("Truncated Bedrock NBT");
    const start = offset;
    offset += length;
    return start;
  };
  const byte = () => data.readUInt8(take(1));
  const int32 = () => data.readInt32LE(take(4));
  const string = () => {
    const length = data.readUInt16LE(take(2));
    const start = take(length);
    return data.toString("utf8", start, start + length);
  };
  const array = <T,>(width: number, next: () => T) => {
    const length = int32();
    if (length < 0 || length > (data.length - offset) / width) throw Error("Invalid Bedrock NBT array length");
    return Array.from({ length }, next);
  };
  function read(type: number, parent?: string): Tag {
    switch (type) {
      case 1: return { type, value: data.readInt8(take(1)) };
      case 2: return { type, value: data.readInt16LE(take(2)) };
      case 3: return int(int32());
      case 4: return { type, value: data.readBigInt64LE(take(8)) };
      case 5: return { type, value: data.readFloatLE(take(4)) };
      case 6: return { type, value: data.readDoubleLE(take(8)) };
      case 7: {
        const length = int32(), start = take(length);
        const bytes = data.subarray(start, start + length);
        // Retained block entities must not keep the entire source structure alive.
        return { type, value: blockIndices ? Buffer.from(bytes) : bytes };
      }
      case 8: return str(string());
      case 9: {
        const element = byte();
        return list(element, array(1, () => read(element)));
      }
      case 10: {
        const result: Compound = Object.create(null);
        for (let kind = byte(); kind !== 0; kind = byte()) {
          const key = string();
          if (blockIndices && kind === 9 && key === "block_indices") {
            const element = byte(), count = int32();
            if ((element !== 9 && element !== 11) || count < 1 || count > 2) throw Error("Invalid structure block layers");
            for (let i = 0; i < count; i++) {
              const indexType = element === 9 ? byte() : 3;
              const length = int32() * 4;
              // Entity-only structures encode empty lists with TAG_End.
              if (indexType !== 3 && (length || indexType !== 0)) throw Error("Expected Bedrock block indices");
              const start = take(length);
              blockIndices.push(data.subarray(start, start + length));
            }
          } else result[key] = read(kind);
        }
        return obj(result);
      }
      case 11: return { type, value: array(4, int32) };
      case 12: return { type, value: array(8, () => data.readBigInt64LE(take(8))) };
      default: throw Error("Unsupported Bedrock NBT tag " + type);
    }
  }
  if (byte() !== 10) throw Error("Expected a Bedrock NBT compound");
  string();
  return compound(read(10));
}

function writeNbt(root: Compound, little: boolean): Buffer {
  let data = Buffer.alloc(4096), offset = 0;
  function reserve(length: number) {
    if (offset + length > data.length) {
      const next = Buffer.alloc(Math.max(data.length * 2, offset + length));
      data.copy(next, 0, 0, offset);
      data = next;
    }
    const start = offset;
    offset += length;
    return start;
  }
  function byte(value: number) { const at = reserve(1); data[at] = value; }
  function int32(value: number) { const at = reserve(4); data[little ? "writeInt32LE" : "writeInt32BE"](value, at); }
  function long(value: bigint) { const at = reserve(8); data[little ? "writeBigInt64LE" : "writeBigInt64BE"](value, at); }
  function string(value: string) {
    if (little) {
      const length = Buffer.byteLength(value), start = reserve(2 + length);
      data.writeUInt16LE(length, start);
      data.write(value, start + 2, length, "utf8");
      return;
    }
    // Java's DataOutput.writeUTF uses modified UTF-8 over UTF-16 code units.
    const start = reserve(2);
    for (let i = 0; i < value.length; i++) {
      const code = value.charCodeAt(i);
      if (code >= 1 && code <= 0x7f) byte(code);
      else if (code <= 0x7ff) { byte(0xc0 | (code >> 6)); byte(0x80 | (code & 0x3f)); }
      else { byte(0xe0 | (code >> 12)); byte(0x80 | ((code >> 6) & 0x3f)); byte(0x80 | (code & 0x3f)); }
    }
    data.writeUInt16BE(offset - start - 2, start);
  }
  function write(tag: Tag) {
    switch (tag.type) {
      case 1: byte(tag.value); break;
      case 2: { const at = reserve(2); data[little ? "writeInt16LE" : "writeInt16BE"](tag.value, at); break; }
      case 3: int32(tag.value); break;
      case 4: long(tag.value); break;
      case 5: { const at = reserve(4); data[little ? "writeFloatLE" : "writeFloatBE"](tag.value, at); break; }
      case 6: { const at = reserve(8); data[little ? "writeDoubleLE" : "writeDoubleBE"](tag.value, at); break; }
      case 7: { int32(tag.value.length); const at = reserve(tag.value.length); tag.value.copy(data, at); break; }
      case 8: string(tag.value); break;
      case 9: byte(tag.element); int32(tag.value.length); tag.value.forEach(write); break;
      case 10:
        for (const [key, child] of Object.entries(tag.value)) { byte(child.type); string(key); write(child); }
        byte(0);
        break;
      case 11: int32(tag.value.length); tag.value.forEach(int32); break;
      case 12: int32(tag.value.length); tag.value.forEach(long); break;
    }
  }
  byte(10);
  string("");
  write(obj(root));
  return data.subarray(0, offset);
}

export function writeBedrock(root: Compound): Buffer {
  return Buffer.from(writeNbt(root, true));
}

export function writeJava(root: Compound): Buffer {
  return gzipSync(writeNbt(root, false));
}
