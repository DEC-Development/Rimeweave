import { legacyBindings } from "./legacy-client.mts";
import type { EntityPlan } from "../../../sdk/entity-plan.mts";
import type { ModelBone } from "./visuals.mts";
import { parseMolang } from "../particles/molang-parser.mts";
import { emitJava, number, type Expression } from "../particles/expression.mts";
import { visualNumber } from "./visual-condition.mts";

const variable = (name: string): Expression => ({ kind: "variable", name });
const query: Record<string, string> = {
  life_time: "visualAge",
  anim_time: "elapsed",
  state_time: "elapsed",
  ground_speed: "entity.getDeltaMovement().horizontalDistance()*20d",
  modified_move_speed: "speed",
  modified_distance_moved: "entity.walkAnimation.position()",
  body_y_rotation: "entity.yBodyRot",
  body_x_rotation: "entity.getXRot()",
  target_x_rotation: "visualTargetAngle(entity,true)",
  target_y_rotation: "visualTargetAngle(entity,false)",
  head_x_rotation: "entity.getXRot()",
  head_y_rotation: "net.minecraft.util.Mth.wrapDegrees(entity.getYHeadRot()-entity.yBodyRot)",
  is_moving: "(moving?1d:0d)",
  is_swimming: "(entity.isSwimming()?1d:0d)",
  is_sneaking: "(entity.isCrouching()?1d:0d)",
  is_baby: "(entity.isBaby()?1d:0d)",
  is_using_item: "(entity.isUsingItem()?1d:0d)",
  is_on_ground: "(entity.onGround()?1d:0d)",
  is_in_water: "(entity.isInWater()?1d:0d)",
  is_on_fire: "(entity.isOnFire()?1d:0d)",
  health: "entity.getHealth()",
  has_target: "(visualTarget(entity)!=null?1d:0d)",
  camera_pitch:
    "net.minecraft.client.Minecraft.getInstance().gameRenderer.getMainCamera().getXRot()",
  camera_yaw: "net.minecraft.client.Minecraft.getInstance().gameRenderer.getMainCamera().getYRot()",
};

/** Lower an imported bone expression via the shared Molang parser, preserving its numeric semantics. */
export function legacyAnimationNumber(
  source: string,
  entity: EntityPlan,
  namespace: string,
  part: string,
  channel: string,
  axis: number,
  bones: Map<string, ModelBone>,
  resolving = new Set<string>(),
): string {
  const field = ["x", "y", "z"][axis];
  const current =
    channel === "rotation"
      ? `Math.toDegrees(${part}.${field}Rot-${part}.getInitialPose().${field}Rot)${axis === 0 ? "" : "*-1d"}`
      : channel === "scale"
        ? `${part}.${field}Scale`
        : `(${part}.${field}-${part}.getInitialPose().${field})${axis === 1 ? "*-1d" : ""}`;
  const locals = new Map<string, Expression>();
  const bindings: Parameters<typeof parseMolang>[1] = {
    reference(name) {
      if (/^(?:t|temp)\./.test(name)) return locals.get(name.split(".")[1]);
      if (name === "math.pi") return number(Math.PI);
      if (name === "this") return variable("this");
      if (name.startsWith("q.") || name.startsWith("query."))
        return variable("query." + name.split(".")[1]);
      if (name.startsWith("v.") || name.startsWith("variable."))
        return variable("variable." + name.split(".")[1]);
      return undefined;
    },
    literal(name) {
      return variable("literal:" + name);
    },
    call(name, args) {
      const normalized = name.replace(/^q\./, "query.");
      if (
        normalized === "query.camera_rotation" &&
        args.length === 1 &&
        args[0].kind === "number" &&
        [0, 1].includes(args[0].value)
      )
        return variable(args[0].value === 0 ? "query.camera_pitch" : "query.camera_yaw");
      if (
        /^query\.head_[xy]_rotation$/.test(normalized) &&
        args.length === 1 &&
        args[0].kind === "number" &&
        args[0].value === 0
      )
        return variable(normalized);
      if (
        normalized === "query.get_default_bone_pivot" &&
        args.length === 2 &&
        args[0].kind === "variable" &&
        args[0].name.startsWith("literal:") &&
        args[1].kind === "number"
      ) {
        const bone = bones.get(args[0].name.slice(8)),
          index = args[1].value;
        if (!bone || ![0, 1, 2].includes(index)) throw Error("Invalid bone pivot in " + source);
        return number(bone.pivot?.[index] ?? 0);
      }
      return undefined;
    },
  };
  const statements = source
    .split(";")
    .map((value) => value.trim())
    .filter(Boolean);
  for (const statement of statements.slice(0, -1)) {
    const match = /^(?:t|temp)\.([a-z_][a-z0-9_]*)\s*=\s*(.+)$/i.exec(statement);
    if (!match)
      throw Error("Stateful legacy animation statements need typed gameplay callbacks: " + source);
    locals.set(match[1].toLowerCase(), parseMolang(match[2], bindings));
  }
  const result = statements.at(-1)?.replace(/^return\s+/i, "");
  if (!result) throw Error("Missing legacy animation expression");
  const tree = parseMolang(result, bindings);
  return emitJava(tree, (name, fallback) => {
    if (name === "this") return current;

    const [scope, key] = name.split(".");
    const parameter = entity.client?.parameters?.[key];
    if (parameter !== undefined) return visualNumber(parameter, entity, namespace, "java", false);
    const expression =
      scope === "variable" ? legacyBindings(entity)?.variables.get(key) : undefined;
    if (expression !== undefined) {
      if (resolving.has(key))
        throw Error("Imported client variable depends on itself; declare a typed parameter: " + key);
      resolving.add(key);
      try {
        return legacyAnimationNumber(expression, entity, namespace, part, channel, axis, bones, resolving);
      } finally {
        resolving.delete(key);
      }
    }
    if (name === "variable.attack_time") return "entity.getAttackAnim(0f)";
    if (name === "variable.has_target") return query.has_target;
    if (scope === "query" && Object.hasOwn(query, key)) return query[key];
    if (fallback !== undefined) return fallback;
    throw Error(
      "Imported animation needs a declared client parameter or supported query: " +
        name +
        " in " +
        source,
    );
  });
}
