import type { Entity, Player } from "@dec-development/rimeweave/runtime";

export const trainingGuardId = "winter_visuals:training_guard";
export const hintInterval = 5;

// 只保留最近一次出手的结果，避免把演示提示写进存档。
const results = new Map<string, { text: string; ticks: number }>();

export function report(guard: Entity, text: string) {
  results.set(guard.id, { text, ticks: 40 });
}

export function guardHint(guard: Entity) {
  switch (guard.typeId) {
    case trainingGuardId:
      if (guard.state === "swing") return "铜甲 · 观察杖尖的雪花和钟声";
      return "铜甲 · 空手交互试挥杖，也可用作蓝甲的练习靶";
    case "winter_visuals:sentinel":
      return results.get(guard.id)?.text ?? "蓝甲 · 空手交互释放霜爆，试着让铜甲站在 6 格内";
    case "winter_visuals:frost_guardian":
      if (guard.state === "windup") return "霜卫 · 正在蓄力，现在攻击可打断";
      if (guard.state === "stagger") return "霜卫 · 蓄力已打断";
      if (guard.state === "enrage") return "霜卫 · 半血狂暴，接下来连续施法两次";
      return results.get(guard.id)?.text ?? "霜卫 · 交互举盾施法，蓄力时攻击可打断";
  }
}

export function updateGuide(players: Player[]) {
  for (const player of players) {
    const target = player.raycast(10)?.entity;
    const hint = target && guardHint(target);
    if (hint) player.actionBar(hint);
  }
  for (const [id, result] of results) {
    result.ticks -= hintInterval;
    if (result.ticks <= 0) results.delete(id);
  }
}
