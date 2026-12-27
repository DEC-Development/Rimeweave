import type { BlockPlan } from "../../../sdk/content-plan.mts";
import type { BlockStateValue, BlockBox } from "../../../sdk/block.mts";
function checkedStates(block: Pick<BlockPlan, "id" | "states">) {
  const states = Object.entries(block.states ?? {});
  let combinations = 1;
  for (const [key, values] of states) {
    if (
      !/^[a-z][a-z0-9_]*$/.test(key) ||
      !Array.isArray(values) ||
      values.length < 2 ||
      new Set(values).size !== values.length ||
      values.some((value) => typeof value !== typeof values[0])
    )
      throw Error("Invalid block state: " + block.id + "." + key);
    for (const value of values)
      if (
        typeof value === "string"
          ? !/^[a-z0-9_]+$/.test(value)
          : typeof value === "number"
            ? !Number.isInteger(value) || value < 0 || value > 32767
            : typeof value !== "boolean"
      )
        throw Error("Invalid block state value: " + key);
    combinations *= values.length;
  }
  if (combinations > 256) throw Error("Block state combinations exceed 256: " + block.id);
  return states;
}
export function validateBlockStates(block: BlockPlan) {
  checkedStates(block);
  for (const variant of block.variants ?? []) {
    if (!Object.keys(variant.when).length)
      throw Error("Variant must select a block state: " + block.id);
    for (const [key, value] of Object.entries(variant.when))
      if (value === undefined || !block.states?.[key]?.includes(value))
        throw Error("Unknown block variant state: " + key);
    if (Object.keys(variant).length < 2) throw Error("Empty block variant: " + block.id);
  }
  for (const properties of [block, ...(block.variants ?? [])]) {
    for (const box of [properties.collision, properties.selection])
      if (box && !validBox(box)) throw Error("Invalid block box: " + block.id);
    if (
      properties.redstone &&
      (!Number.isInteger(properties.redstone.output) ||
        properties.redstone.output < 0 ||
        properties.redstone.output > 15)
    )
      throw Error("Invalid redstone output: " + block.id);
    if (
      properties.light !== undefined &&
      (!Number.isInteger(properties.light) || properties.light < 0 || properties.light > 15)
    )
      throw Error("Invalid variant light: " + block.id);
  }
}
function validBox(box: BlockBox) {
  return (
    box.from.length === 3 &&
    box.to.length === 3 &&
    box.from.every((v, i) => Number.isFinite(v) && v >= 0 && box.to[i] <= 16 && box.to[i] > v)
  );
}
export function stateCombinations(block: Pick<BlockPlan, "id" | "states">) {
  let combinations: Record<string, BlockStateValue>[] = [{}];
  for (const [key, values] of checkedStates(block))
    combinations = combinations.flatMap((state) =>
      values.map((value) => ({ ...state, [key]: value })),
    );
  return combinations;
}
export function blockCombinations(block: BlockPlan) {
  return stateCombinations(block).map((state) => {
    const properties = {
      texture: block.texture,
      materials: { ...(block.materials === "variants" ? {} : block.materials) },
      model: block.model as import("../../../sdk/block.mts").BlockModel | false | undefined,
      light: block.light,
      collision: block.collision,
      selection: block.selection,
      redstone: block.redstone,
    };
    for (const variant of block.variants ?? [])
      if (Object.entries(variant.when).every(([key, value]) => state[key] === value)) {
        Object.assign(properties.materials, variant.materials);
        for (const key of [
          "texture",
          "model",
          "light",
          "collision",
          "selection",
          "redstone",
        ] as const) {
          if (variant[key] !== undefined) Object.assign(properties, { [key]: variant[key] });
        }
      }
    return { state, ...properties };
  });
}
