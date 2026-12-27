type Compound = Record<string, Tag>;
type Tag =
  | { type: 1 | 2 | 3 | 5 | 6; value: number }
  | { type: 4; value: bigint }
  | { type: 7; value: Buffer }
  | { type: 8; value: string }
  | { type: 9; element: number; value: Tag[] }
  | { type: 10; value: Compound }
  | { type: 11; value: number[] }
  | { type: 12; value: bigint[] };
const int = (value: number): Tag => ({ type: 3, value });
const str = (value: string): Tag => ({ type: 8, value });
const obj = (value: Compound): Tag => ({ type: 10, value });
const list = (element: number, value: Tag[]): Tag => ({ type: 9, element, value });

function compound(tag?: Tag): Compound {
  if (tag?.type !== 10) throw Error("Expected a Bedrock NBT compound");
  return tag.value;
}
function entries(tag?: Tag): Tag[] {
  if (tag?.type !== 9) throw Error("Expected a Bedrock NBT list");
  return tag.value;
}
function numbers(tag?: Tag): number[] {
  if (tag?.type === 11) return tag.value;
  return entries(tag).map(item => {
    if (typeof item.value !== "number") throw Error("Expected a Bedrock NBT number");
    return item.value;
  });
}
function text(tag?: Tag): string {
  if (tag?.type !== 8) throw Error("Expected a Bedrock NBT string");
  return tag.value;
}

export { type Compound, type Tag, int, str, obj, list, compound, entries, numbers, text };
