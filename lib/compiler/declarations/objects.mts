import type { BlockPlan, ItemPlan, ProjectilePlan } from "../../../sdk/content-plan.mts";
import { blockViews, applyViews } from "../blocks/render.mts";
import { scriptHooks } from "../../../sdk/script.mts";
import type { Config } from "../../project/types.mts";
import type { Registry } from "./registry.mts";
import type { Evaluator } from "./evaluate.mts";
/** Resolve local references and translate script fields into content plans. */
export function registerContent(
  declaration: "defineBlock" | "defineItem" | "defineProjectile",
  args: unknown[],
  c: Config,
  registry: Registry,
  { callbacks, evaluate }: Evaluator,
) {
  const { creativeSequence, references, blocks, items, projectiles } = registry;
  const value: Record<string, unknown> = { ...(args[0] as object) };
  if (declaration !== "defineProjectile") creativeSequence.push(value.id as string);
  const kind =
    declaration === "defineBlock" ? "block" : declaration === "defineItem" ? "item" : "projectile";
  const qualify = (ref: string | { readonly id: string }) =>
    typeof ref === "string" ? ref : c.id + ":" + ref.id;
  if (kind === "block") {
    const block = args[0] as Parameters<typeof import("../../../sdk/block.mts").defineBlock>[0];
    if (block.support) {
      const { blocks, upper } = block.support;
      const supportId = (ref: string | { readonly id: string }) =>
        qualify(ref === "self" ? block : ref);
      value.support = {
        ...block.support,
        blocks: blocks?.map(supportId),
        upper: upper && { ...upper, block: supportId(upper.block) },
      };
    }
  }
  if (kind === "item") {
    const item = args[0] as Parameters<typeof import("../../../sdk/item.mts").defineItem>[0];
    if (item.repair)
      value.repair = {
        items: item.repair.items.map(qualify),
        rates: item.repair.rates?.map((rate) => ({ ...rate, items: rate.items.map(qualify) })),
      };
    if (item.craftRemainder !== undefined) {
      value.craftRemainder = item.craftRemainder.id;
      references.push({ kind: "itemRef", id: item.craftRemainder.id });
    }
    if (typeof item.blockPlacer === "object") value.blockPlacer = qualify(item.blockPlacer);
    if (item.entityPlacer) {
      const { entity, useOn, dispenseOn } = item.entityPlacer;
      value.entityPlacer = {
        entity: qualify(entity),
        useOn: useOn?.map(qualify),
        dispenseOn: dispenseOn?.map(qualify),
      };
    }
    const overrides = item.tool?.effectiveAgainst;
    if (Array.isArray(overrides)) {
      value.tool = {
        ...item.tool,
        effectiveAgainst: Object.fromEntries(
          overrides.map(([block, speed]) => [qualify(block), speed]),
        ),
      };
    }
    if (typeof item.projectile === "object") value.projectile = item.projectile.id;
  }
  const hooks = scriptHooks(kind, value);
  if (Object.keys(hooks).length) value.events = hooks;
  if (kind === "block" && value.states && Object.hasOwn(value.states, "rw_view"))
    throw Error("Reserved native block property rw_view: " + value.id);
  if (value.data !== undefined) {
    if (kind === "projectile") throw Error("Projectile data is unsupported: " + value.id);
    if (
      !value.data ||
      typeof value.data !== "object" ||
      Array.isArray(value.data) ||
      Object.entries(value.data).some(
        ([k, v]) =>
          !/^[a-zA-Z_][a-zA-Z0-9_]{0,99}$/.test(k) ||
          !(typeof v === "boolean" || typeof v === "string" || Number.isFinite(v)),
      )
    )
      throw Error("Expected scalar data defaults: " + value.id);
    if (kind === "block") {
      value.blockEntity = { initialData: value.data };
    } else {
      if (value.maxStackSize !== undefined && value.maxStackSize !== 1)
        throw Error("Item data requires maxStackSize 1: " + value.id);
      value.maxStackSize = 1;
    }
  }
  if (kind === "block") {
    if (value.onTick) value.tickInterval ??= 1;
    if (value.render) {
      const views = blockViews(callbacks.get(value.render as Function), evaluate);
      applyViews(value as unknown as BlockPlan, views);
      value.events = { onPlace: () => {}, ...(value.events as object) };
    }
    blocks.add(value as unknown as BlockPlan);
  } else if (kind === "item") {
    if (value.cooldown !== undefined) {
      const use = value.use as ItemPlan["use"];
      value.use = { ...use, cooldownTicks: value.cooldown };
    }
    items.add(value as unknown as ItemPlan);
  } else projectiles.add(value as unknown as ProjectilePlan);
  return args[0];
}
