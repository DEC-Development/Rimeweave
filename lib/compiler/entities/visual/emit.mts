import type { EntityPlan } from "../../../../sdk/entity-plan.mts";
import { nativeStateId } from "../../../../sdk/entity-runtime.mts";
import { expressionType, type Expr, type Field } from "./expression.mts";

// During validation the logical property name is sufficient. The pack writer supplies
// the native expression for properties stored together in a single field.
export type VisualTarget = "java" | "bedrock" | {
  propertyExpression(namespace: string, entity: EntityPlan, key: string): string;
};

export function emitVisualExpression(
  expression: Expr,
  entity: EntityPlan,
  namespace: string,
  target: VisualTarget,
  inController: boolean,
  clock: "state" | "clip" = "state",
) {
  const java = target === "java";
  const names: Record<Exclude<Field, "behavior">, string> = java
    ? {
        moving: "moving",
        speed: "speed",
        age: "visualAge",
        onGround: "entity.onGround()",
        inWater: "entity.isInWater()",
        onFire: "entity.isOnFire()",
        hurt: "(entity.hurtTime>0)",
        health: "entity.getHealth()",
        elapsed: "elapsed",
        finished: "finished",
        anyFinished: "anyFinished",
        lookPitch: "entity.getXRot()",
        lookYaw: "net.minecraft.util.Mth.wrapDegrees(entity.getYHeadRot()-entity.yBodyRot)",
        bodyYaw: "entity.yBodyRot",
        sneaking: "entity.isCrouching()",
        swimming: "entity.isSwimming()",
        usingItem: "entity.isUsingItem()",
        baby: "entity.isBaby()",
        groundSpeed: "(entity.getDeltaMovement().horizontalDistance()*20d)",
        distanceMoved: "entity.walkAnimation.position()",
        sprinting: "entity.isSprinting()",
        jumping: "(!entity.onGround()&&entity.getDeltaMovement().y>0)",
        attackProgress: "entity.getAttackAnim(0f)",
        hasTarget: "visualTarget(entity)!=null",
        targetPitch: "visualTargetAngle(entity,true)",
        targetYaw: "visualTargetAngle(entity,false)",
      }
    : {
        moving: "query.is_moving",
        speed: "query.modified_move_speed",
        age: "query.life_time",
        onGround: "query.is_on_ground",
        inWater: "query.is_in_water",
        onFire: "query.is_on_fire",
        hurt: "(query.hurt_time>0)",
        health: "query.health",
        elapsed: clock === "clip" ? "query.anim_time" : "query.state_time",
        finished: "query.all_animations_finished",
        anyFinished: "query.any_animation_finished",
        lookPitch: "query.head_x_rotation(0)",
        lookYaw: "query.head_y_rotation(0)",
        bodyYaw: "query.body_y_rotation",
        sneaking: "query.is_sneaking",
        swimming: "query.is_swimming",
        usingItem: "query.is_using_item",
        baby: "query.is_baby",
        groundSpeed: "query.ground_speed",
        distanceMoved: "query.modified_distance_moved",
        sprinting: "query.is_sprinting",
        jumping: "query.is_jumping",
        attackProgress: "variable.attack_time",
        hasTarget: "query.has_target",
        targetPitch: "query.target_x_rotation",
        targetYaw: "query.target_y_rotation",
      };
  function emit(node: Expr): string {
    if ("property" in node) {
      const { key, initial } = node.property;
      if (!entity.client?.properties?.includes(node.property))
        throw Error("Undeclared visual property for " + entity.id + ": " + key);
      if (typeof target === "object") return target.propertyExpression(namespace, entity, key);
      if (!java) return "query.property('" + namespace + ":rw_view_" + key + "')";
      const read = `((rimeweave.mod_${namespace}.GameAccess.ViewerVisuals)(Object)entity).rwVisual("${key}")`;
      return typeof initial === "boolean" ? `(${read} != 0)` : read;
    }
    if ("field" in node) {
      if (node.field === "behavior") throw Error("Compare behavior with a state name");
      if (!inController && (node.field === "elapsed" || node.field === "finished" || node.field === "anyFinished"))
        throw Error("Render conditions cannot read animation-state time");
      return names[node.field];
    }
    if ("value" in node) {
      if (typeof node.value === "number") return java ? `${node.value}d` : String(node.value);
      if (typeof node.value === "boolean")
        return java ? String(node.value) : node.value ? "1.0" : "0.0";
      throw Error("Animation state name must be compared with behavior");
    }
    if ("not" in node) return `!(${emit(node.not)})`;
    if ("call" in node) {
      const args = node.args.map(emit);
      if (!java && (node.call === "sin" || node.call === "cos"))
        return `math.${node.call}((${args[0]})*${180 / Math.PI})`;
      if(!java&&["asin","acos","atan","atan2"].includes(node.call))
        return `(math.${node.call}(${args.join(",")})*${Math.PI/180})`;
      if(!java&&node.call==="log")return `math.ln(${args[0]})`;
      if(node.call==="trunc")return java?`((${args[0]})<0?Math.ceil(${args[0]}):Math.floor(${args[0]}))`:`math.trunc(${args[0]})`;
      if(node.call==="sign")return java?`Math.signum(${args[0]})`:`((${args[0]})==0?0:math.sign(${args[0]}))`;
      if(node.call==="tan"&&!java)return `(math.sin((${args[0]})*${180/Math.PI})/math.cos((${args[0]})*${180/Math.PI}))`;
      if(node.call==="hypot"&&!java)return `math.sqrt(math.pow(${args[0]},2)+math.pow(${args[1]},2))`;
      if(node.call==="round"&&!java)return `math.floor((${args[0]})+0.5)`;
      return `${java ? "Math" : "math"}.${node.call}(${args.join(",")})`;
    }
    if ("condition" in node) return `(${emit(node.condition)}?${emit(node.yes)}:${emit(node.no)})`;
    if (expressionType(node.left) === "behavior") {
      const field = "field" in node.left ? node.left : node.right,
        constant = field === node.left ? node.right : node.left;
      if (!("field" in field) || field.field !== "behavior" || !("value" in constant))
        throw Error("Compare behavior with a literal state name");
      const name = constant.value;
      if (
        name !== undefined &&
        (typeof name !== "string" || !Object.hasOwn(entity.stateMachine?.states ?? {}, name))
      )
        throw Error("Unknown behavior state in animation: " + name);
      if (java)
        return `${node.op === "!=" ? "!" : ""}java.util.Objects.equals(behaviorState,${name === undefined ? "null" : JSON.stringify(name)})`;
      if (name === undefined)
        return entity.stateMachine
          ? node.op === "=="
            ? "0.0"
            : "1.0"
          : node.op === "=="
            ? "1.0"
            : "0.0";
      return `(query.property('${namespace}:state') ${node.op} ${nativeStateId(name)})`;
    }
    if (!java && node.op === "%") return `math.mod(${emit(node.left)},${emit(node.right)})`;
    return `(${emit(node.left)} ${node.op} ${emit(node.right)})`;
  }
  return emit(expression);
}
