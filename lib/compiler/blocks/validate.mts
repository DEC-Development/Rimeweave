import { existsSync } from "node:fs";
import { join } from "node:path";
import type { BlockPlan } from "../../../sdk/content-plan.mts";
import type { Config } from "../../project/types.mts";
import { compareVersions } from "../../project/versions.mts";
import type { ContentAssets } from "../content/shared.mts";
import { loadItemGeometry, javaItemElements } from "../models/item-geometry.mts";
import { validateContainerScreen } from "../ui/container.mts";
import { validateBlockStates } from "./states.mts";

function validateBlockProperties(block: BlockPlan) {
  if (block.mapColor !== undefined && !/^#[0-9a-fA-F]{6}$/.test(block.mapColor))
    throw Error("Invalid block map color: " + block.id);
  if (
    block.lightDampening !== undefined &&
    (!Number.isInteger(block.lightDampening) ||
      block.lightDampening < 0 ||
      block.lightDampening > 15)
  )
    throw Error("Invalid block light dampening: " + block.id);
  if (block.opacity !== undefined && !["opaque", "cutout", "translucent"].includes(block.opacity))
    throw Error("Invalid block render method: " + block.id);
  if (block.preferredTool && !["axe", "pickaxe", "shovel", "hoe"].includes(block.preferredTool))
    throw Error("Invalid preferred tool: " + block.id);
  if (
    block.tags &&
    (!Array.isArray(block.tags) || block.tags.some((tag) => typeof tag !== "string" || !tag))
  )
    throw Error("Invalid block tags: " + block.id);
  for (const mesh of [block.mesh, ...(block.variants ?? []).map((v) => v.mesh)])
    if (mesh !== undefined && !/^[a-zA-Z0-9_.-]+$/.test(mesh))
      throw Error("Invalid block mesh: " + block.id);
  const support = block.support;
  if (
    support &&
    (!["up", "side"].includes(support.face) ||
      [...(support.blocks ?? []), ...(support.upper ? [support.upper.block] : [])].some(
        (id) => !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id),
      ))
  )
    throw Error("Invalid block support: " + block.id);
  if (
    support?.upper &&
    (!Object.keys(support.upper.when).length ||
      Object.entries(support.upper.when).some(
        ([key, value]) => !block.states?.[key]?.includes(value),
      ))
  )
    throw Error("Invalid upper block state: " + block.id);
  for (const materials of [
    block.materials === "variants" ? undefined : block.materials,
    ...(block.variants ?? []).map((variant) => variant.materials),
  ])
    for (const material of Object.values(materials ?? {})) {
      if (typeof material === "string") {
        if (!Object.hasOwn(materials!, material))
          throw Error("Unknown block material reference: " + block.id);
      } else if (
        !!material.texture === !!material.textureKey ||
        (material.texture && !/^textures\/[a-z0-9_./-]+$/.test(material.texture)) ||
        (material.textureKey && !/^[a-z0-9_./-]+$/.test(material.textureKey)) ||
        (material.opacity && !["opaque", "cutout", "translucent"].includes(material.opacity))
      )
        throw Error("Invalid Bedrock block material: " + block.id);
    }
}

function validateBlockContainer(c: Config, block: BlockPlan) {
  if (block.blockEntity?.initialData)
    for (const [key, value] of Object.entries(block.blockEntity.initialData)) {
      if (!/^[a-zA-Z0-9_.-]{1,100}$/.test(key) || JSON.stringify(value)?.length > 8000)
        throw Error("Invalid block entity data key or value: " + block.id + "." + key);
    }
  if (
    c.targets.includes("bedrock") &&
    c.mode !== "runtime" &&
    (block.blockEntity || block.container?.loot)
  )
    throw Error("Block entity data and loot containers require Bedrock runtime mode: " + block.id);
  if (
    block.container &&
    (!Number.isInteger(block.container.rows) ||
      block.container.rows < 1 ||
      block.container.rows > 6 ||
      (block.container.title !== undefined &&
        (typeof block.container.title !== "string" || !block.container.title.trim())))
  )
    throw Error("Invalid container definition: " + block.id);
  validateContainerScreen(c, block);
}

function validateBlockVariants(block: BlockPlan, assets: ContentAssets) {
  for (const variant of block.variants ?? [])
    if (variant.texture) {
      const texture = variant.texture.endsWith(".png") ? variant.texture : variant.texture + ".png";
      if (
        !/^textures\/[a-z0-9_./-]+$/.test(texture) ||
        texture.split("/").includes("..") ||
        !assets ||
        assets.legacy ||
        !existsSync(join(assets.root, texture))
      )
        throw Error("Missing block variant texture: " + texture);
    }
  if (
    block.variants?.some(
      (variant) => variant.drop !== undefined && !["none", "block"].includes(variant.drop),
    )
  )
    throw Error("Invalid Bedrock state drops: " + block.id);
  if (block.variants?.some((variant) => variant.drop && variant.loot))
    throw Error("Bedrock state cannot specify two loot tables: " + block.id);
  if (
    block.variants?.some(
      (variant) =>
        variant.rotation &&
        (variant.rotation.length !== 3 ||
          variant.rotation.some((angle) => !Number.isFinite(angle) || angle % 90 !== 0)),
    )
  )
    throw Error("Invalid Bedrock state rotation: " + block.id);
  if (block.materials === "variants") {
    // 不同排列可以分别控制材质与旋转；只需确保每组状态至少匹配一个材质排列。
    const materialVariants = (block.variants ?? []).filter(
      (variant) => variant.texture || variant.materials,
    );
    const keys = [...new Set(materialVariants.flatMap((variant) => Object.keys(variant.when)))];
    const covers = (index: number, matching: typeof materialVariants): boolean => {
      if (!matching.length) return false;
      if (index === keys.length) return true;
      const key = keys[index];
      const values = block.states?.[key];
      return (
        !!values?.length &&
        values.every((value) =>
          covers(
            index + 1,
            matching.filter(
              (variant) => variant.when[key] === undefined || variant.when[key] === value,
            ),
          ),
        )
      );
    };
    if (!covers(0, materialVariants))
      throw Error("Bedrock state materials do not cover every state: " + block.id);
  }
  for (const variant of block.variants ?? []) {
    if (variant.mapColor !== undefined && !/^#[0-9a-fA-F]{6}$/.test(variant.mapColor))
      throw Error("Invalid block state map color: " + block.id);
    if (
      variant.lightDampening !== undefined &&
      (!Number.isInteger(variant.lightDampening) ||
        variant.lightDampening < 0 ||
        variant.lightDampening > 15)
    )
      throw Error("Invalid block state light dampening: " + block.id);
    for (const value of [variant.destroyTime, variant.explosionResistance])
      if (value !== undefined && (!Number.isFinite(value) || value < 0))
        throw Error("Invalid block state strength: " + block.id);
  }
}

function validateBlockHooks(c: Config, block: BlockPlan) {
  if (
    block.tickInterval !== undefined &&
    (!Number.isInteger(block.tickInterval) ||
      block.tickInterval < 1 ||
      block.tickInterval > 32767 ||
      !block.events?.onTick)
  )
    throw Error("Invalid block tick interval: " + block.id);
  if (block.events?.onTick && !block.tickInterval)
    throw Error("Block onTick requires tickInterval: " + block.id);
  for (const rule of block.tickRanges ?? []) {
    if (
      !block.tickInterval ||
      rule.range.length !== 2 ||
      rule.range.some((tick) => !Number.isInteger(tick) || tick < 1 || tick > 32767) ||
      rule.range[0] > rule.range[1] ||
      Object.entries(rule.when).some(([key, value]) => !block.states?.[key]?.includes(value))
    )
      throw Error("Invalid block tick range: " + block.id);
    if (
      c.targets.includes("bedrock") &&
      Object.keys(rule.when).length &&
      !block.variants?.some((variant) =>
        Object.entries(rule.when).every(([key, value]) => variant.when[key] === value),
      )
    )
      throw Error("Bedrock state tick requires a matching variant: " + block.id);
  }
  for (const hook of Object.keys(block.events ?? {}))
    if (
      ![
        "onPlace",
        "onInteract",
        "beforeInteract",
        "beforeBreak",
        "afterBreak",
        "onRandomTick",
        "onTick",
        "onContainerChange",
      ].includes(hook)
    )
      throw Error("Unknown block hook: " + hook);
  if (block.events?.onContainerChange && !block.container?.screen)
    throw Error("Container change hook requires a native container screen: " + block.id);
}

export function validateBlocks(c: Config, blocks: readonly BlockPlan[], assets: ContentAssets) {
  for (const block of blocks) {
    validateBlockProperties(block);
    validateBlockContainer(c, block);
    validateBlockStates(block);
    if (
      c.targets.includes("bedrock") &&
      Object.values(block.states ?? {}).some((values) => values.length > 16)
    )
      throw Error("Bedrock block states allow at most 16 values: " + block.id);
    if (block.inventoryIcon !== undefined) {
      const icon = block.inventoryIcon;
      if (
        typeof icon !== "string" ||
        !/^textures\/[a-z0-9_./-]+$/.test(icon) ||
        icon.split("/").includes("..") ||
        !assets ||
        assets.legacy ||
        !existsSync(join(assets.root, icon.endsWith(".png") ? icon : icon + ".png"))
      )
        throw Error("Missing or invalid block inventory icon: " + block.id);
    }
    validateBlockVariants(block, assets);
    for (const model of [block.model, ...(block.variants ?? []).map((variant) => variant.model)])
      if (model) {
        const geometry = loadItemGeometry(c, model);
        if (
          c.targets.some(
            (target) => target === "fabric" || target === "neoforge" || target === "forge",
          )
        )
          javaItemElements(geometry, [8, 0, 8]);
      }
    if (
      c.targets.includes("netease") &&
      (block.states || block.variants || block.events?.onRandomTick || block.events?.onTick)
    )
      throw Error(
        "Block state permutations and TS ticks require a newer NetEase backend: " + block.id,
      );
    if (c.targets.includes("netease") && block.container?.loot)
      throw Error(
        "Container loot initialization is unavailable on the current NetEase backend: " + block.id,
      );
    if (
      c.targets.includes("netease") &&
      block.blockEntity &&
      (block.container || Object.keys(block.blockEntity.initialData ?? {}).length)
    )
      throw Error(
        "Block entity initial data is unavailable on the current NetEase backend: " + block.id,
      );
    if (
      c.targets.includes("bedrock") &&
      compareVersions(c.resolvedMinecraft ?? "1.21.50", "1.21.120") < 0 &&
      (block.redstone || block.variants?.some((variant) => variant.redstone))
    )
      throw Error("Redstone output requires Bedrock 1.21.120 or newer: " + block.id);
    validateBlockHooks(c, block);
    for (const value of [block.destroyTime, block.explosionResistance])
      if (value !== undefined && (!Number.isFinite(value) || value < 0))
        throw Error("Invalid block strength: " + block.id);
    if (
      block.light !== undefined &&
      (!Number.isInteger(block.light) || block.light < 0 || block.light > 15)
    )
      throw Error("Invalid block light: " + block.id);
    if (block.dropsSelf !== undefined && typeof block.dropsSelf !== "boolean")
      throw Error("Invalid block drops: " + block.id);
  }
}
