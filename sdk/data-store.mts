import type { DataStore, DataValue } from "./game.mts";

type Bank = 0 | 1;
interface Manifest { bank: Bank; chunks: number; length: number; checksum: number }

interface RawDataStore {
  get(key: string): string | null | undefined;
  set(key: string, value: string | null): void;
}

const inlineLimit = 8000;
const chunkSize = 4000;
const maxChunks = 256;
const marker = "!rw-data-v1:";

function checksum(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  return hash >>> 0;
}

function manifest(value: string | null | undefined): Manifest | undefined {
  if (value == null || !value.startsWith(marker)) return;
  const info = JSON.parse(value.slice(marker.length)) as Manifest;
  if (!info || (info.bank !== 0 && info.bank !== 1) ||
      !Number.isSafeInteger(info.chunks) || info.chunks < 1 || info.chunks > maxChunks ||
      !Number.isSafeInteger(info.length) || info.length < 1 || info.length > maxChunks * chunkSize ||
      !Number.isSafeInteger(info.checksum) || info.checksum < 0 || info.checksum > 0xffffffff)
    throw Error("Invalid persistent data manifest");
  return info;
}

/** Internal storage codec shared by the world, entity, block and item bridges. */
export function createDataStore(raw: RawDataStore): DataStore {
  function key(name: string) {
    if (!/^[a-zA-Z0-9_.-]{1,100}$/.test(name)) throw Error("Invalid data key: " + name);
    return name;
  }
  // The internal prefix is outside the public key alphabet, so legacy user keys
  // and metadata can never collide.
  const meta = (name: string, bank: Bank) => "~rw:" + name + ":" + bank + ":meta";
  const chunk = (name: string, bank: Bank, index: number) => "~rw:" + name + ":" + bank + ":" + index;
  function clean(name: string, bank: Bank) {
    const info = manifest(raw.get(meta(name, bank)));
    if (!info) return;
    if (info.bank !== bank) throw Error("Invalid persistent data bank");
    for (let i = 0; i < info.chunks; i++) raw.set(chunk(name, bank, i), null);
    raw.set(meta(name, bank), null);
  }
  function cleanup(name: string, bank: Bank) {
    try { clean(name, bank); }
    catch (error) { console.warn("Rimeweave data cleanup: " + String(error)); }
  }
  return {
    get<T extends DataValue>(name: string): T | undefined {
      const value = raw.get(key(name));
      if (value == null) return;
      const info = manifest(value);
      if (!info) return JSON.parse(value) as T;
      const chunks = Array.from({ length: info.chunks }, (_, index) => {
        const part = raw.get(chunk(name, info.bank, index));
        if (part == null) throw Error("Missing persistent data chunk " + index);
        return part;
      });
      const encoded = chunks.join("");
      if (encoded.length !== info.length || checksum(encoded) !== info.checksum)
        throw Error("Corrupt persistent data for " + name);
      return JSON.parse(encoded) as T;
    },
    set(name, value) {
      key(name);
      const encoded = JSON.stringify(value, (_key, item) => {
        if (typeof item === "number" && !Number.isFinite(item)) throw Error("Data numbers must be finite");
        if (item === undefined || typeof item === "function" || typeof item === "symbol")
          throw Error("Data must be JSON serializable");
        return item;
      });
      if (!encoded || encoded.length > chunkSize * maxChunks) throw Error("Data value exceeds storage capacity");
      const previous = manifest(raw.get(name));
      if (encoded.length <= inlineLimit) {
        raw.set(name, encoded);
        if (previous) { cleanup(name, 0); cleanup(name, 1); }
        return;
      }
      const bank = previous?.bank === 0 ? 1 : 0;
      clean(name, bank);
      const parts: string[] = [];
      for (let start = 0; start < encoded.length;) {
        let end = Math.min(encoded.length, start + chunkSize);
        // Don't split a UTF-16 surrogate pair at the native string boundary.
        if (end < encoded.length && /[\uD800-\uDBFF]/.test(encoded[end - 1])) end--;
        parts.push(encoded.slice(start, end));
        start = end;
      }
      if (parts.length > maxChunks) throw Error("Data value exceeds storage capacity");
      const info: Manifest = { bank, chunks: parts.length, length: encoded.length, checksum: checksum(encoded) };
      const header = marker + JSON.stringify(info);
      raw.set(meta(name, bank), header);
      for (let i = 0; i < parts.length; i++) raw.set(chunk(name, bank, i), parts[i]);
      // The original key is the only commit point. Inline values retain their old encoding.
      raw.set(name, header);
      if (previous) cleanup(name, previous.bank);
    },
    delete(name) {
      raw.set(key(name), null);
      cleanup(name, 0);
      cleanup(name, 1);
    },
  };
}
