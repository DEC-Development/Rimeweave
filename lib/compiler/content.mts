import { validateWorlds } from "./worldgen.mts";
import type { PlayerAnimation } from "../../sdk/motion.mts";
import type { BlockPlan, ItemPlan, ProjectilePlan } from "../../sdk/content-plan.mts";
import { validateStatus } from "./status/validate.mts";
import type { AttributeDefinition } from "../../sdk/attributes.mts";
import type { EffectDefinition } from "../../sdk/effects.mts";
import type { EnchantmentDefinition } from "../../sdk/enchantments.mts";
import { existsSync } from "node:fs";
import { join } from "node:path";

import { validateBlockStates } from "./blocks/states.mts";

import { validateRecipes } from "./recipes/validate.mts";
import type { RecipeDefinition } from "../../sdk/recipe.mts";

import type { Config } from "../project/types.mts";
import { loadItemGeometry, javaItemElements, javaArmorMesh } from "./models/item-geometry.mts";
import { maxDurability, toolProfile, repairIngredients } from "./tools/tool-profile.mts";
import { ammunitionIds, chargeTicks, projectileDamageStages, rangedAppearance } from "./items/projectiles.mts";
import { projectAssets } from "../project/assets.mts";
import { validateContainerScreen } from "./ui/container.mts";
import { compareVersions } from "../project/versions.mts";

import { planCreative, type CreativePlan } from "./creative.mts";

export interface ContentDefinitions {
  dimensions?: import("../../sdk/worldgen.mts").WorldDefinition[];
  creativeSequence?: string[];
  creativePlan?: CreativePlan;
  rendering?: boolean;
  itemUses?: { item: string; fn: string }[];
  screens?: import("./ui/screen.mts").ScreenPlan[];
  modelRigs?: Record<string, import("../../sdk/entity-model.mts").ModelRig>;
  blocks: BlockPlan[];
  items: ItemPlan[];
  playerAnimations?: PlayerAnimation[];
  projectiles?: ProjectilePlan[];
  recipes?: RecipeDefinition[];
  attributes?: AttributeDefinition[];
  effects?: EffectDefinition[];
  enchantments?: EnchantmentDefinition[];
}

export function validateContent(c: Config, definitions: ContentDefinitions): ContentDefinitions {

  const ids = new Set<string>(),
    assets = projectAssets(c);
  for (const definition of [...definitions.blocks, ...definitions.items]) {
    if (
      !definition ||
      typeof definition.id !== "string" ||
      !/^[a-z][a-z0-9_]{0,63}$/.test(definition.id)
    )
      throw Error("Invalid block or item id");
    if (ids.has(definition.id)) throw Error("Duplicate block/item id: " + definition.id);
    ids.add(definition.id);
    if (
      typeof definition.texture !== "string" ||
      !/^textures\/[a-z0-9_./-]+$/.test(definition.texture) ||
      definition.texture.split("/").includes("..")
    )
      throw Error("Invalid texture: " + definition.id);
    const texture = definition.texture.endsWith(".png")
      ? definition.texture
      : definition.texture + ".png";
    if (!assets || assets.legacy || !existsSync(join(assets.root, texture)))
      throw Error(`Missing shared texture ${texture} for ${definition.id}`);
    if (
      definition.displayName !== undefined &&
      (typeof definition.displayName !== "string" ||
        !definition.displayName.trim() ||
        /[\r\n]/.test(definition.displayName))
    )
      throw Error("Invalid display name: " + definition.id);
    if (
      definition.events &&
      (typeof definition.events !== "object" ||
        Object.values(definition.events).some((callback) => typeof callback !== "function"))
    )
      throw Error("Expected typed content callback: " + definition.id);
    if (c.mode !== "runtime" && definition.events && Object.keys(definition.events).length)
      throw Error("Content code hooks require runtime mode: " + definition.id);
  }
  const projectiles = definitions.projectiles ?? [];
  const projectileIds = new Set<string>();
  for (const projectile of projectiles) {
    if (!projectile || typeof projectile.id !== "string" || !/^[a-z][a-z0-9_]{0,63}$/.test(projectile.id) || projectileIds.has(projectile.id))
      throw Error("Invalid or duplicate projectile id: " + projectile?.id);
    projectileIds.add(projectile.id);
    if(projectile.igniteTicks!==undefined&&(!Number.isInteger(projectile.igniteTicks)||projectile.igniteTicks<0||projectile.igniteTicks>12000))throw Error("Invalid projectile ignition: "+projectile.id);
    if(projectile.damageGrowth){
      const {multiplier,steps,intervalTicks=1}=projectile.damageGrowth;
      if(!Number.isFinite(multiplier)||multiplier<1||!Number.isInteger(steps)||steps<1||steps>120||!Number.isInteger(intervalTicks)||intervalTicks<1||steps*intervalTicks>=1200||projectileDamageStages(projectile).some(d=>!Number.isFinite(d)||d>32767))
        throw Error("Invalid projectile damage growth: "+projectile.id);
    }
    for (const inertia of [projectile.inertia, projectile.liquidInertia])
      if (inertia !== undefined && (!Number.isFinite(inertia) || inertia < 0 || inertia > 2))
        throw Error("Invalid projectile inertia: " + projectile.id);
    if (projectile.lifetimeTicks !== undefined && (!Number.isSafeInteger(projectile.lifetimeTicks) || projectile.lifetimeTicks < 1))
      throw Error("Invalid projectile lifetime: " + projectile.id);
    const texture = projectile.texture;
    if(typeof texture !== "string" || !/^textures\/[a-z0-9_./-]+$/.test(texture) || texture.split("/").includes("..") || !assets || assets.legacy || !existsSync(join(assets.root,texture.endsWith(".png")?texture:texture+".png")))
      throw Error("Missing or invalid projectile texture: " + projectile.id);
    if (!Number.isFinite(projectile.damage) || projectile.damage < 0 || projectile.damage > 32767 || (projectile.speed !== undefined && (!Number.isFinite(projectile.speed) || projectile.speed < 0 || projectile.speed > 10)) || (projectile.gravity !== undefined && (!Number.isFinite(projectile.gravity) || projectile.gravity < 0 || projectile.gravity > 1)))
      throw Error("Invalid projectile physics: " + projectile.id);
    for (const [hook,callback] of Object.entries(projectile.events ?? {})) {
      if (!["onLaunch","onHitEntity","onHitBlock"].includes(hook) || typeof callback !== "function") throw Error("Invalid projectile hook: " + hook);
      if (c.mode !== "runtime") throw Error("Projectile callbacks require runtime mode: " + projectile.id);
    }
    if (ids.has("rw_projectile_" + projectile.id)) throw Error("Reserved projectile render item identifier: " + projectile.id);
  }
  for (const block of definitions.blocks) {
    if (block.mapColor !== undefined && !/^#[0-9a-fA-F]{6}$/.test(block.mapColor)) throw Error("Invalid block map color: " + block.id);
    if (block.lightDampening !== undefined && (!Number.isInteger(block.lightDampening) || block.lightDampening < 0 || block.lightDampening > 15)) throw Error("Invalid block light dampening: " + block.id);
    if (block.renderMethod !== undefined && !["opaque", "alpha_test", "blend"].includes(block.renderMethod)) throw Error("Invalid block render method: " + block.id);
    if (block.tags && (!Array.isArray(block.tags) || block.tags.some(tag => typeof tag !== "string" || !tag))) throw Error("Invalid block tags: " + block.id);
    if (block.bedrockGeometry && !/^geometry\.[a-zA-Z0-9_.-]+$/.test(block.bedrockGeometry)) throw Error("Invalid Bedrock block geometry: " + block.id);
    for (const placement of [block.bedrockPlacement, ...(block.variants ?? []).map(variant => variant.bedrockPlacement)])
      if (placement?.some(rule => !rule.faces.length || rule.faces.some(face => !face) || rule.blocks?.some(id => !id))) throw Error("Invalid Bedrock placement filter: " + block.id);
    for (const materials of [block.bedrockMaterials, ...(block.variants ?? []).map(variant => variant.bedrockMaterials)])
    for (const material of Object.values(materials ?? {})) {
      if (typeof material === "string") {
        if (!Object.hasOwn(materials!, material)) throw Error("Unknown block material reference: " + block.id);
      } else if (!!material.texture === !!material.textureKey ||
        (material.texture && !/^textures\/[a-z0-9_./-]+$/.test(material.texture)) ||
        (material.textureKey && !/^[a-z0-9_./-]+$/.test(material.textureKey)) ||
        (material.renderMethod && !["opaque", "alpha_test", "blend"].includes(material.renderMethod)))
        throw Error("Invalid Bedrock block material: " + block.id);
    }
    if(block.blockEntity?.initialData)for(const [key,value] of Object.entries(block.blockEntity.initialData)){
      if(!/^[a-zA-Z0-9_.-]{1,100}$/.test(key)||JSON.stringify(value)?.length>8000)throw Error("Invalid block entity data key or value: "+block.id+"."+key);
    }
    if(c.targets.includes("bedrock")&&c.mode!=="runtime"&&(block.blockEntity||block.container?.loot))throw Error("Block entity data and loot containers require Bedrock runtime mode: "+block.id);
    if(block.container&&(!Number.isInteger(block.container.rows)||block.container.rows<1||block.container.rows>6||(block.container.title!==undefined&&(typeof block.container.title!=="string"||!block.container.title.trim()))))throw Error("Invalid container definition: "+block.id);
    validateContainerScreen(c, block);
    validateBlockStates(block);
    if(c.targets.includes("bedrock")&&Object.values(block.states??{}).some(values=>values.length>16))throw Error("Bedrock block states allow at most 16 values: "+block.id);
    if (block.inventoryIcon !== undefined) {
      const icon = block.inventoryIcon;
      if (typeof icon !== "string" || !/^textures\/[a-z0-9_./-]+$/.test(icon) ||
          icon.split("/").includes("..") || !assets || assets.legacy ||
          !existsSync(join(assets.root, icon.endsWith(".png") ? icon : icon + ".png")))
        throw Error("Missing or invalid block inventory icon: " + block.id);
    }
    for(const variant of block.variants??[])if(variant.texture){const texture=variant.texture.endsWith(".png")?variant.texture:variant.texture+".png";if(!/^textures\/[a-z0-9_./-]+$/.test(texture)||texture.split("/").includes("..")||!assets||assets.legacy||!existsSync(join(assets.root,texture)))throw Error("Missing block variant texture: "+texture);}
    if (block.variants?.some(variant => variant.bedrockDrop !== undefined && !["none", "block"].includes(variant.bedrockDrop)))
      throw Error("Invalid Bedrock state drops: " + block.id);
    if (block.variants?.some(variant => variant.bedrockDrop && variant.bedrockLoot))
      throw Error("Bedrock state cannot specify two loot tables: " + block.id);
    if (block.variants?.some(variant => variant.bedrockRotation &&
      (variant.bedrockRotation.length !== 3 || variant.bedrockRotation.some(angle => !Number.isFinite(angle) || angle % 90 !== 0))))
      throw Error("Invalid Bedrock state rotation: " + block.id);
    if (block.bedrockFullCollision && block.collision !== undefined)
      throw Error("Bedrock full collision cannot override a declared collision box: " + block.id);
    if (block.bedrockVariantMaterialsOnly) {
      // 不同排列可以分别控制材质与旋转；只需确保每组状态至少匹配一个材质排列。
      const materialVariants = (block.variants ?? []).filter(variant => variant.texture || variant.bedrockMaterials);
      const keys = [...new Set(materialVariants.flatMap(variant => Object.keys(variant.when)))];
      const covers = (index: number, matching: typeof materialVariants): boolean => {
        if (!matching.length) return false;
        if (index === keys.length) return true;
        const key = keys[index];
        const values = block.states?.[key];
        return !!values?.length && values.every(value => covers(index + 1,
          matching.filter(variant => variant.when[key] === undefined || variant.when[key] === value)));
      };
      if (!covers(0, materialVariants)) throw Error("Bedrock state materials do not cover every state: " + block.id);
    }
    for (const variant of block.variants ?? []) {
      if (variant.mapColor !== undefined && !/^#[0-9a-fA-F]{6}$/.test(variant.mapColor)) throw Error("Invalid block state map color: " + block.id);
      if (variant.lightDampening !== undefined && (!Number.isInteger(variant.lightDampening) || variant.lightDampening < 0 || variant.lightDampening > 15)) throw Error("Invalid block state light dampening: " + block.id);
      for (const value of [variant.destroyTime, variant.explosionResistance])
        if (value !== undefined && (!Number.isFinite(value) || value < 0)) throw Error("Invalid block state strength: " + block.id);
    }
    for(const model of [block.model,...(block.variants??[]).map(variant=>variant.model)])if(model){const geometry=loadItemGeometry(c,model);if(c.targets.some(target=>target==="fabric"||target==="neoforge"||target==="forge"))javaItemElements(geometry,[8,0,8]);}
    if(c.targets.includes("netease")&&(block.states||block.variants||block.events?.onRandomTick||block.events?.onTick))throw Error("Block state permutations and TS ticks require a newer NetEase backend: "+block.id);
    if(c.targets.includes("netease")&&block.container?.loot)throw Error("Container loot initialization is unavailable on the current NetEase backend: "+block.id);
    if(c.targets.includes("netease")&&block.blockEntity&&(block.container||Object.keys(block.blockEntity.initialData??{}).length))throw Error("Block entity initial data is unavailable on the current NetEase backend: "+block.id);
    if(c.targets.includes("bedrock")&&compareVersions(c.resolvedMinecraft??"1.21.50","1.21.120")<0&&(block.redstone||block.variants?.some(variant=>variant.redstone)))throw Error("Redstone output requires Bedrock 1.21.120 or newer: "+block.id);
    if(block.tickInterval!==undefined&&(!Number.isInteger(block.tickInterval)||block.tickInterval<1||block.tickInterval>32767||!block.events?.onTick))throw Error("Invalid block tick interval: "+block.id);
    if(block.events?.onTick&&!block.tickInterval)throw Error("Block onTick requires tickInterval: "+block.id);
    for (const rule of block.tickRanges ?? []) {
      if (!block.tickInterval || rule.range.length !== 2 || rule.range.some(tick => !Number.isInteger(tick) || tick < 1 || tick > 32767) || rule.range[0] > rule.range[1] ||
          Object.entries(rule.when).some(([key, value]) => !block.states?.[key]?.includes(value)))
        throw Error("Invalid block tick range: " + block.id);
      if (c.targets.includes("bedrock") && Object.keys(rule.when).length &&
          !block.variants?.some(variant => Object.entries(rule.when).every(([key, value]) => variant.when[key] === value)))
        throw Error("Bedrock state tick requires a matching variant: " + block.id);
    }
    for (const hook of Object.keys(block.events ?? {}))
      if (!["onPlace", "onInteract", "beforeInteract", "beforeBreak", "afterBreak", "onRandomTick", "onTick", "onContainerChange"].includes(hook))
        throw Error("Unknown block hook: " + hook);
    if (block.events?.onContainerChange && !block.container?.screen)
      throw Error("Container change hook requires a native container screen: " + block.id);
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
    if (block.events?.afterBreak && (c.targets.includes("neoforge")||c.targets.includes("forge")))
      throw Error("afterBreak is unavailable on NeoForge: " + block.id);
  }
  for (const item of definitions.items) {
    const tool=toolProfile(item), durability=maxDurability(item);
    for (const hook of Object.keys(item.events ?? {}))
      if (
        ![
          "beforeUse",
          "onUse",
          "onUseOnBlock",
          "onHitEntity",
          "beforeMine",
          "onMineBlock",
          "onUseComplete",
          "onConsume",
          "onEquip",
          "onUnequip",
          "onDurabilityChange",
          "onBreak",
          "onRepair",
          "onChargeStart",
          "onChargeRelease",
        ].includes(hook)
      )
        throw Error("Unknown item hook: " + hook);
    if (
      item.maxStackSize !== undefined &&
      (!Number.isInteger(item.maxStackSize) || item.maxStackSize < 1 || item.maxStackSize > 64)
    )
      throw Error("Invalid item stack size: " + item.id);
    if (item.compostChance !== undefined &&
        (!Number.isFinite(item.compostChance) || item.compostChance < 0 || item.compostChance > 1))
      throw Error("Invalid compost chance: " + item.id);
    if (item.fuelTicks !== undefined && (!Number.isInteger(item.fuelTicks) || item.fuelTicks < 0))
      throw Error("Invalid fuel duration: " + item.id);
    if (
      durability !== undefined &&
      (!Number.isInteger(durability) ||
        durability < 1 ||
        durability > 32767 ||
        (item.maxStackSize ?? 1) !== 1)
    )
      throw Error("Durable items require stack size one: " + item.id);
    if (item.handEquipped !== undefined && typeof item.handEquipped !== "boolean")
      throw Error("Invalid hand equipped property: " + item.id);
    if(item.allowOffhand!==undefined&&typeof item.allowOffhand!=="boolean")throw Error("Invalid offhand property: "+item.id);
    if(item.stackedByData!==undefined&&typeof item.stackedByData!=="boolean")throw Error("Invalid item data stacking: "+item.id);
    if(item.hoverTextColor!==undefined&&!/^[a-z_]+$/.test(item.hoverTextColor))throw Error("Invalid item tooltip color: "+item.id);
    if(item.canDestroyInCreative!==undefined&&typeof item.canDestroyInCreative!=="boolean")throw Error("Invalid creative block breaking: "+item.id);
    if(item.bedrockToolDefaults!==undefined&&typeof item.bedrockToolDefaults!=="boolean")throw Error("Invalid native tool defaults: "+item.id);
    if (item.blockPlacer && !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(item.blockPlacer))
      throw Error("Invalid item block placer: " + item.id);
    if (item.entityPlacer && [item.entityPlacer.entity, ...(item.entityPlacer.useOn ?? []), ...(item.entityPlacer.dispenseOn ?? [])]
        .some(id => !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id)))
      throw Error("Invalid item entity placer: " + item.id);
    if ((item.blockPlacer || item.entityPlacer) && c.targets.includes("bedrock") &&
        (Object.keys(item.events ?? {}).some(key => key !== "onUseOnBlock") || item.food?.effects?.length))
      throw Error("Native block placer cannot be combined with other item callbacks on Bedrock: " + item.id);
    if (item.tags && (!Array.isArray(item.tags) || item.tags.some(tag => typeof tag !== "string" || !tag)))
      throw Error("Invalid item tags: " + item.id);
    if (item.enchantable && (!item.enchantable.slot || !Number.isInteger(item.enchantable.value) || item.enchantable.value < 0))
      throw Error("Invalid item enchantability: " + item.id);
    if(item.repair&&(!durability||!Array.isArray(item.repair.items)))throw Error("Repair requires a durable item and repair material list: "+item.id);
    if (item.repair?.rates?.some(rule => !rule.items.length ||
      rule.items.some(id => !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id)) ||
      !Number.isFinite(rule.fraction) || rule.fraction <= 0 || rule.fraction > 1))
      throw Error("Invalid repair rate: " + item.id);
    if (item.durabilityDamageChance === "default" && !durability)
      throw Error("Invalid durability damage chance: " + item.id);
    if (item.durabilityDamageChance && item.durabilityDamageChance !== "default" && (!durability ||
      !Number.isInteger(item.durabilityDamageChance.min) || !Number.isInteger(item.durabilityDamageChance.max) ||
      item.durabilityDamageChance.min < 0 || item.durabilityDamageChance.max > 100 ||
      item.durabilityDamageChance.min > item.durabilityDamageChance.max))
      throw Error("Invalid durability damage chance: " + item.id);
    for (const value of [item.bedrockDamage, item.bedrockMiningSpeed])
      if (value !== undefined && (!Number.isFinite(value) || value < 0))
        throw Error("Invalid Bedrock combat or mining value: " + item.id);
    if (item.legacyBedrockKnockbackResistance !== undefined &&
      (!Number.isFinite(item.legacyBedrockKnockbackResistance) || item.legacyBedrockKnockbackResistance < 0 || item.legacyBedrockKnockbackResistance > 1))
      throw Error("Invalid legacy knockback resistance: " + item.id);
    if (item.bedrockDigging && (typeof item.bedrockDigging.useEfficiency !== "boolean" ||
      item.bedrockDigging.speeds.some(entry => !Number.isFinite(entry.speed) || entry.speed < 0 ||
        (typeof entry.block !== "string" && typeof entry.block?.tags !== "string"))))
      throw Error("Invalid Bedrock digging profile: " + item.id);
    const materials=repairIngredients(item);
    if(materials.some(id=>typeof id!=="string"||!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id))||new Set(materials).size!==materials.length)throw Error("Invalid repair materials: "+item.id);
    if((item.events?.onDurabilityChange||item.events?.onBreak||item.events?.onRepair)&&!durability)throw Error("Durability callbacks require a durable item: "+item.id);
    if(item.projectile&&!projectileIds.has(item.projectile))throw Error("Unknown projectile: " + item.projectile);
    if(item.ranged||item.throwable){
      if(tool||item.food||item.equipment||item.use?.durationTicks||item.use?.animation||item.ranged&&item.throwable)throw Error("Conflicting ranged item behavior: "+item.id);
      const ticks=chargeTicks(item);
      if(!Number.isInteger(ticks)||ticks<(item.ranged?1:0)||ticks>1200)throw Error("Invalid charge duration: "+item.id);
      if(item.ranged){
        if(!["bow","crossbow"].includes(item.ranged.kind)||item.projectile)throw Error("Invalid ranged weapon: "+item.id);
        const ids=ammunitionIds(item);
        if(!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length)throw Error("Invalid ammunition list: "+item.id);
        for(const id of ids){
          if(id==="minecraft:arrow")continue;
          const ammunition=definitions.items.find(ammo=>ammo.id===id);
          if(!ammunition?.projectile||!projectileIds.has(ammunition.projectile)||ammunition.ranged)throw Error("Ranged weapons require a registered projectile ammunition item: "+item.id);
        }
        const enchantability=item.ranged.enchantability??1;
        if(!Number.isInteger(enchantability)||enchantability<0||enchantability>255)throw Error("Invalid ranged enchantability: "+item.id);
      }else if(!item.projectile||durability)throw Error("Throwable requires a projectile and a consumable item stack: "+item.id);
      if(item.events?.onUseComplete)throw Error("Use onChargeRelease for charged ranged items: "+item.id);
    }
    if((item.events?.onChargeStart||item.events?.onChargeRelease)&&!chargeTicks(item))throw Error("Charge callbacks require a charged item: "+item.id);
    if(item.wear&&!tool)throw Error("Tool wear settings require a tool or weapon: "+item.id);
    if(item.weapon&&!Number.isInteger(item.weapon.attackDamage))throw Error("Invalid weapon attack damage: "+item.id);
    if(tool) {
      if(item.tool?.unbreakable && (item.durability !== undefined || (item.maxStackSize ?? 1) !== 1))
        throw Error("Unbreakable tools require stack size one and no explicit durability: "+item.id);
      if(item.equipment || (item.food && tool.kind !== "sword"))throw Error("Only swords support combining tools with food: "+item.id);
      if(!Number.isFinite(tool.miningSpeed)||tool.miningSpeed<1||tool.miningSpeed>32767)throw Error("Invalid mining speed: "+item.id);
      if(!Number.isInteger(tool.attackDamage)||tool.attackDamage<1||tool.attackDamage>32767)throw Error("Invalid attack damage: "+item.id);
      if(!Number.isInteger(tool.enchantability)||tool.enchantability<0||tool.enchantability>255)throw Error("Invalid tool enchantability: "+item.id);
      for(const cost of [tool.onHit,tool.onMine])if(!Number.isInteger(cost)||cost<0||cost>32767)throw Error("Invalid durability wear cost: "+item.id);
      if(c.targets.includes("netease")){
        if(tool.onHit!==tool.nativeHit||tool.onMine!==tool.nativeMine)throw Error("NetEase only supports native tool wear costs: "+item.id);
        // Legacy NetEase ties material repairs to mining level and speed.
        if(tool.tier==="netherite"&&materials.length)throw Error("NetEase tier four does not support material repair; set repair.items to [] or select a lower tier: "+item.id);
        if(tool.tier!=="netherite"&&(materials.length!==tool.nativeRepair.length||materials.some(id=>!tool.nativeRepair.includes(id))))throw Error("NetEase repair materials are fixed by tool tier: "+item.id);
        if((tool.tier==="wood"&&tool.miningSpeed!==2)||(tool.tier==="gold"&&tool.miningSpeed===2))throw Error("NetEase distinguishes wood and gold repair materials by mining speed: "+item.id);
      }
    }else if(item.repair&&c.targets.includes("netease")&&materials.length)throw Error("NetEase legacy item format cannot declare custom material repair for non-tools: "+item.id);

    const requireTexture = (path: string) => {
      if (
        typeof path !== "string" ||
        !/^textures\/[a-z0-9_./-]+$/.test(path) ||
        path.split("/").includes("..") ||
        !assets ||
        assets.legacy ||
        !existsSync(join(assets.root, path.endsWith(".png") ? path : path + ".png"))
      )
        throw Error("Missing or invalid item texture: " + path);
    };
    if(item.ranged?.appearance){
      const appearance=item.ranged.appearance;
      const count=typeof appearance.pulling==="number"?appearance.pulling:appearance.pulling?.length;
      if(!Number.isInteger(count)||count<1||count>16||item.model)
        throw Error("Ranged texture frames require a sprite item with one to sixteen pulling textures: "+item.id);
      if(appearance.loaded&&item.ranged.kind!=="crossbow")throw Error("Loaded texture requires a crossbow: "+item.id);
      const frames=rangedAppearance(item)!;
      for(const texture of frames.pulling)requireTexture(texture);
      if(frames.loaded)requireTexture(frames.loaded);
    }
    if (item.use) {
      if (item.use.movementModifier !== undefined && item.use.movementModifier !== "default" &&
          (!Number.isFinite(item.use.movementModifier) || item.use.movementModifier < 0))
        throw Error("Invalid item use movement modifier: " + item.id);
      for (const ticks of [item.use.durationTicks, item.use.cooldownTicks])
        if (ticks !== undefined && (!Number.isInteger(ticks) || ticks < 0 || ticks > 72000))
          throw Error("Invalid item use timing: " + item.id);
      if (item.use.bedrockDurationTicks !== undefined && (!Number.isInteger(item.use.bedrockDurationTicks) || item.use.bedrockDurationTicks < 0 || item.use.bedrockDurationTicks > 600000))
        throw Error("Invalid Bedrock item use timing: " + item.id);
      if (
        item.use.animation !== undefined &&
        !["none", "eat", "drink", "bow", "block", "crossbow"].includes(item.use.animation)
      )
        throw Error("Invalid item use animation: " + item.id);
    }
    if (item.food) {
      if (
        !Number.isInteger(item.food.nutrition) ||
        item.food.nutrition < 0 ||
        item.food.nutrition > 20
      )
        throw Error("Invalid nutrition: " + item.id);
      const saturation = item.food.saturationModifier ?? 0.6;
      if (!Number.isFinite(saturation) || saturation < 0 || saturation > 2)
        throw Error("Invalid saturation modifier: " + item.id);
      if (item.food.alwaysEdible !== undefined && typeof item.food.alwaysEdible !== "boolean")
        throw Error("Invalid food hunger flag: " + item.id);
      if (item.food.convertsTo && !/^minecraft:[a-z0-9_]+$/.test(item.food.convertsTo))
        throw Error("Invalid food container identifier: " + item.id);
      if (item.use?.durationTicks === 0)
        throw Error("Food needs a positive use duration: " + item.id);
      if (item.equipment)
        throw Error("Food and wearable item behaviors cannot be combined: " + item.id);
      if (c.targets.includes("netease") && ![0.1, 0.3, 0.6, 0.8, 1, 1.2].includes(saturation))
        throw Error("NetEase food requires saturation 0.1, 0.3, 0.6, 0.8, 1 or 1.2: " + item.id);
    }
    if (item.equipment) {
      const gear = item.equipment;
      if (!["head", "chest", "legs", "feet", "offhand"].includes(gear.slot))
        throw Error("Invalid equipment slot: " + item.id);
      if ((item.maxStackSize ?? 1) !== 1)
        throw Error("Equipment requires stack size one: " + item.id);
      if (item.use?.durationTicks) throw Error("Equipment cannot have charged use: " + item.id);
      if (gear.slot !== "offhand") {
        requireTexture(gear.texture);
        if (gear.geometry) {
          const geometry = loadItemGeometry(c, { geometry: gear.geometry });
          if (c.targets.some((target) => target === "fabric" || target === "neoforge" || target === "forge"))
            javaArmorMesh(geometry, gear.slot);
        }
        if (!Number.isInteger(gear.protection) || gear.protection < 0 || gear.protection > 20)
          throw Error("Invalid armor protection: " + item.id);
        if (
          gear.enchantability !== undefined &&
          (!Number.isInteger(gear.enchantability) ||
            gear.enchantability < 0 ||
            gear.enchantability > 255)
        )
          throw Error("Invalid armor enchantability: " + item.id);
        if (
          gear.toughness !== undefined &&
          (!Number.isFinite(gear.toughness) || gear.toughness < 0 || gear.toughness > 20)
        )
          throw Error("Invalid armor toughness: " + item.id);
        if (
          gear.knockbackResistance !== undefined &&
          (!Number.isFinite(gear.knockbackResistance) ||
            gear.knockbackResistance < 0 ||
            gear.knockbackResistance > 1)
        )
          throw Error("Invalid knockback resistance: " + item.id);
        if (c.targets.includes("bedrock") && (gear.toughness || (gear.knockbackResistance && item.legacyBedrockKnockbackResistance === undefined)))
          throw Error(
            "Bedrock does not support armor toughness or knockback resistance without an explicit legacy component: " + item.id,
          );
      }
    }
    if (item.events?.onConsume && !item.food) throw Error("onConsume requires food: " + item.id);
    if (item.events?.onUseComplete && !item.food && !item.use?.durationTicks)
      throw Error("onUseComplete requires a positive use duration: " + item.id);
    if ((item.events?.onEquip || item.events?.onUnequip) && !item.equipment)
      throw Error("Equipment hooks require equipment: " + item.id);
    if (item.model) {
      if (item.model.texture) requireTexture(item.model.texture);
      const geometry = loadItemGeometry(c, item.model);
      if (c.targets.some((target) => target === "fabric" || target === "neoforge" || target === "forge"))
        javaItemElements(geometry);
    }
  }
  validateWorlds(c.id, definitions.dimensions ?? []);
  validateRecipes(c,definitions);
  validateStatus(c,definitions);
  const creativePlan = [...definitions.blocks, ...definitions.items].some(m => m.creative !== undefined)
    ? planCreative(definitions) : undefined;
  return { ...(definitions.dimensions ? {dimensions:definitions.dimensions}:{}), ...(creativePlan ? { creativePlan } : {}), ...(definitions.rendering ? { rendering: true } : {}), playerAnimations:definitions.playerAnimations??[], blocks: definitions.blocks, items: definitions.items, projectiles, recipes: definitions.recipes??[], attributes:definitions.attributes??[], effects:definitions.effects??[], enchantments:definitions.enchantments??[] };
}
