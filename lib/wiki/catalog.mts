import type { ModelGeometry } from "../compiler/entities/visuals.mts";
import type { WikiNotes } from "../../sdk/wiki.mts";
import type { EntityStateMachine, EntityEvent } from "../../sdk/entity-plan.mts";
import type { Program } from "../../sdk/index.mts";

import type { Clip } from "../../simulator/animation.mts";
export type { Clip } from "../../simulator/animation.mts";
export interface Entry {
  kind: string;
  id: string;
  title: string;
  info: WikiNotes;
  details: Record<string, unknown>;
  texture?: string;
  icon?: string;
  layers?: string[];
  model?: ModelGeometry;
  clips: Clip[];
  tab?: string;
  group?: string;
  order?: number;
  health?: number;
  power?: number;
  movement?: number;
  range?: number;
  flying?: boolean;
  goals?: string[];
  states?: EntityStateMachine;
  events?: Record<string, EntityEvent>;
  triggers?: { hurt?: string; interact?: string };
}
export interface Catalog {
  name: string;
  version: string;
  id: string;
  targets: string[];
  world?: import("../../simulator/index.mts").WorldMap;
  entries: Entry[];
  textures: Record<string, string>;
  rules?: Program;
}
export const labels: Record<string, string> = {
  entities: "生物与实体",
  items: "物品",
  blocks: "方块",
  particles: "粒子",
  projectiles: "弹射物",
  huds: "界面",
  recipes: "配方",
  lootTables: "战利品",
  damageTypes: "伤害类型",
  effects: "状态效果",
  attributes: "属性",
  enchantments: "附魔",
  dimensions: "世界与维度",
  playerAnimations: "玩家动画",
  rules: "玩法规则",
  design: "玩法设计",
  project: "项目",
  building: "建筑",
  colors: "染色",
  nature: "自然",
  functional: "功能",
  redstone: "红石",
  tools: "工具",
  combat: "战斗",
  food: "食物",
  materials: "材料",
  spawnEggs: "刷怪蛋",
  idle: "待机",
  drift: "浮游",
  sail: "启航",
  dive: "俯冲",
  walk: "行走",
  flight: "飞行",
  attack: "攻击",
  cast: "施法",
  stagger: "硬直",
  march: "行进",
  recover: "恢复",
  drive: "驾驶",
  interact: "交互",
  hurt: "受击",
  randomStroll: "随机游走",
  meleeAttack: "近身攻击",
  rangedAttack: "远程攻击",
  lookAtPlayer: "观察玩家",
  randomLook: "环顾四周",
  panic: "受惊逃离",
  avoid: "避开目标",
  moveTowardsTarget: "接近目标",
  nearestAttackableTarget: "寻找目标",
  followParent: "跟随亲代",
  float: "漂浮",
  tempt: "食物引诱",
  breed: "繁殖",
  onUse: "使用",
  onUseOnBlock: "对方块使用",
  onHitEntity: "命中实体",
  onPlace: "放置",
  onInteract: "交互",
  onTick: "周期更新",
  onRandomTick: "随机更新",
};
export const label = (s: string) => (Object.hasOwn(labels, s) ? labels[s] : s);
