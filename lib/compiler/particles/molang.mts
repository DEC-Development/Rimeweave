import { emitJava, number } from "./expression.mts";
import { parseMolang } from "./molang-parser.mts";

/** Legacy Molang import path. TypeScript-authored effects consume the neutral tree directly. */
export function molang(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value)) return emitJava(number(value));
  if (typeof value !== "string" || !value.trim())
    throw Error("Expected a number or Molang expression");
  return emitJava(parseMolang(value));
}
