import ts from "typescript";
import type {
  AnimationContext,
  AnimationPredicate,
  VisualNumber,
  EntityMaterial,
} from "../../../sdk/entity-visuals.mts";
import type { VisualProperty } from "../../../sdk/visual-property.mts";
import type { EntityPlan } from "../../../sdk/entity-plan.mts";
import { actionProperty } from "../../../sdk/entity-action-runtime.mts";
import { nativeStateId } from "../../../sdk/entity-runtime.mts";

// During validation the logical property name is sufficient. The pack writer supplies
// the native expression for properties stored together in a single field.
export type VisualTarget = "java" | "bedrock" | {
  propertyExpression(namespace: string, entity: EntityPlan, key: string): string;
};

type Field = keyof AnimationContext;
type Value = number | boolean | string | undefined;
type Expr =
  | { property: VisualProperty }
  | { field: Field }
  | { value: Value }
  | { not: Expr }
  | { op: string; left: Expr; right: Expr }
  | { call: string; args: Expr[] }
  | { condition: Expr; yes: Expr; no: Expr };
const fields: Record<Field, "boolean" | "number" | "behavior"> = {
  behavior: "behavior",
  moving: "boolean",
  speed: "number",
  age: "number",
  onGround: "boolean",
  inWater: "boolean",
  onFire: "boolean",
  hurt: "boolean",
  health: "number",
  elapsed: "number",
  finished: "boolean",
  anyFinished: "boolean",
  lookPitch: "number",
  lookYaw: "number",
  bodyYaw: "number",
  sneaking: "boolean",
  swimming: "boolean",
  usingItem: "boolean",
  baby: "boolean",
  groundSpeed: "number",
  distanceMoved: "number",
  sprinting: "boolean",
  jumping: "boolean",
  attackProgress: "number",
  hasTarget: "boolean",
  targetPitch: "number",
  targetYaw: "number",
};
const operators: Record<number, string> = {
  [ts.SyntaxKind.AmpersandAmpersandToken]: "&&",
  [ts.SyntaxKind.BarBarToken]: "||",
  [ts.SyntaxKind.EqualsEqualsToken]: "==",
  [ts.SyntaxKind.EqualsEqualsEqualsToken]: "==",
  [ts.SyntaxKind.ExclamationEqualsToken]: "!=",
  [ts.SyntaxKind.ExclamationEqualsEqualsToken]: "!=",
  [ts.SyntaxKind.LessThanToken]: "<",
  [ts.SyntaxKind.GreaterThanToken]: ">",
  [ts.SyntaxKind.LessThanEqualsToken]: "<=",
  [ts.SyntaxKind.GreaterThanEqualsToken]: ">=",
  [ts.SyntaxKind.PlusToken]: "+",
  [ts.SyntaxKind.MinusToken]: "-",
  [ts.SyntaxKind.AsteriskToken]: "*",
  [ts.SyntaxKind.SlashToken]: "/",
  [ts.SyntaxKind.PercentToken]: "%",
};
const equality = new Set(["==", "!="]),
  comparison = new Set(["<", ">", "<=", ">="]);
function expressionType(expression: Expr): "boolean" | "number" | "behavior" {
  if ("property" in expression) return typeof expression.property.initial === "boolean" ? "boolean" : "number";
  if ("field" in expression) return fields[expression.field];
  if ("value" in expression)
    return typeof expression.value === "number"
      ? "number"
      : typeof expression.value === "boolean"
        ? "boolean"
        : "behavior";
  if ("not" in expression) return "boolean";
  if ("call" in expression) return "number";
  if ("condition" in expression) return expressionType(expression.yes);
  return ["&&", "||", ...equality, ...comparison].includes(expression.op) ? "boolean" : "number";
}
function isVisualProperty(value: unknown): value is VisualProperty {
  return typeof value === "function" && "key" in value && "initial" in value;
}

export function parseVisualPredicate(
  predicate: AnimationPredicate | ((state: AnimationContext) => number),
  resolveConstant?: (name: string) => unknown,
  expected: "boolean" | "number" = "boolean",
  inputs?: ReadonlyMap<string, Expr>,
): Expr {
  if (isVisualProperty(predicate)) return { property: predicate };
  if ("$action" in predicate && typeof predicate.$action === "string")
    return { op: "==", left: { field: "behavior" }, right: { value: predicate.$action } };
  const source = ts.createSourceFile(
    "visual-condition.ts",
    "(" + predicate.toString() + ")",
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const statement = source.statements[0];
  const fail = (node?: ts.Node): never => {
    throw Error(
      "Unsupported animation condition: " +
        (node?.getText(source) ?? predicate.toString()) +
        ". Use client animation context fields, constants and ordinary TS operators.",
    );
  };
  if (!statement || !ts.isExpressionStatement(statement)) return fail(statement);
  const value = statement.expression;
  const fn = ts.isParenthesizedExpression(value) ? value.expression : value;
  if (!(ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) || fn.parameters.length !== 1)
    return fail(fn);
  const binding = fn.parameters[0].name;
  const objectName = ts.isIdentifier(binding) ? binding.text : undefined;
  const destructured = new Map<string, Field>();
  if (ts.isObjectBindingPattern(binding))
    for (const element of binding.elements) {
      const key = element.propertyName ?? element.name;
      if (
        !ts.isIdentifier(key) ||
        !ts.isIdentifier(element.name) ||
        element.initializer ||
        element.dotDotDotToken ||
        !Object.hasOwn(fields, key.text)
      )
        return fail(element);
      destructured.set(element.name.text, key.text as Field);
    }
  else if (!objectName) return fail(binding);
  const locals=new Map<string,Expr>();
  function lower(node: ts.Expression): Expr {
    if (ts.isParenthesizedExpression(node)) return lower(node.expression);
    if (inputs && ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) &&
        node.expression.text === objectName) return inputs.get(node.name.text) ?? fail(node);
    if (ts.isNumericLiteral(node)) {
      const value = Number(node.text);
      if (!Number.isFinite(value)) return fail(node);
      return { value };
    }
    if (ts.isStringLiteral(node)) return { value: node.text };
    if (node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword)
      return { value: node.kind === ts.SyntaxKind.TrueKeyword };
    if (
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === objectName &&
      Object.hasOwn(fields, node.name.text)
    )
      return { field: node.name.text as Field };
    if (ts.isIdentifier(node)) {
      const local=locals.get(node.text);if(local)return local;
      const field = destructured.get(node.text);
      if (field) return { field };
      if (node.text === "undefined") return { value: undefined };
      const constant = resolveConstant?.(node.text);
      if (
        typeof constant === "string" ||
        typeof constant === "boolean" ||
        (typeof constant === "number" && Number.isFinite(constant))
      )
        return { value: constant };
    }
    if (
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "Math" &&
      node.name.text === "PI"
    )
      return { value: Math.PI };
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === "Math"
    ) {
      const name = node.expression.name.text,
        arity: Record<string, number> = {
          sin: 1,
          cos: 1,
          tan: 1,
          asin: 1,
          acos: 1,
          atan: 1,
          atan2: 2,
          exp: 1,
          log: 1,
          round: 1,
          abs: 1,
          floor: 1,
          ceil: 1,
          trunc: 1,
          sign: 1,
          sqrt: 1,
          min: 2,
          max: 2,
          pow: 2,
          hypot: 2,
        };
      const args = node.arguments.map(lower);
      if (args.some((arg) => expressionType(arg) !== "number")) return fail(node);
      if (["min","max"].includes(name) && args.length>0)
        return args.reduce((left,right)=>({call:name,args:[left,right]}));
      if (arity[name] !== node.arguments.length) return fail(node);
      return { call: name, args };
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.arguments.length === 1
      && ts.isIdentifier(node.arguments[0]) && node.arguments[0].text === objectName) {
      const property = resolveConstant?.(node.expression.text);
      if (isVisualProperty(property)) return { property };
    }
    if (ts.isConditionalExpression(node)) {
      const condition = lower(node.condition),
        yes = lower(node.whenTrue),
        no = lower(node.whenFalse);
      if (expressionType(condition) !== "boolean" || expressionType(yes) !== expressionType(no))
        return fail(node);
      return { condition, yes, no };
    }
    if (ts.isPrefixUnaryExpression(node)) {
      const operand = lower(node.operand),
        type = expressionType(operand);
      if (node.operator === ts.SyntaxKind.ExclamationToken && type === "boolean")
        return { not: operand };
      if (node.operator === ts.SyntaxKind.MinusToken && type === "number")
        return { op: "-", left: { value: 0 }, right: operand };
    }
    if (ts.isBinaryExpression(node)) {
      if (node.operatorToken.kind===ts.SyntaxKind.AsteriskAsteriskToken) {
        const args=[lower(node.left),lower(node.right)];
        if(args.every(arg=>expressionType(arg)==="number"))return {call:"pow",args};
        return fail(node);
      }
      const op = operators[node.operatorToken.kind],
        left = lower(node.left),
        right = lower(node.right),
        a = expressionType(left),
        b = expressionType(right);
      if (op && a === b) {
        if (
          (a === "boolean" && ["&&", "||", "==", "!="].includes(op)) ||
          (a === "number" && !["&&", "||"].includes(op)) ||
          (a === "behavior" && equality.has(op))
        )
          return { op, left, right };
      }
    }
    return fail(node);
  }
  const body=fn.body;
  function block(statements: readonly ts.Statement[], fallback?:()=>Expr): Expr {
    const saved=new Map(locals);
    try {
      for (const [index,statement] of statements.entries()) {
        if(ts.isVariableStatement(statement)&&(statement.declarationList.flags&ts.NodeFlags.Const)) {
          for(const declaration of statement.declarationList.declarations) {
            if(!ts.isIdentifier(declaration.name)||!declaration.initializer)return fail(declaration);
            locals.set(declaration.name.text,lower(declaration.initializer));
          }
          continue;
        }
        if(ts.isReturnStatement(statement)&&statement.expression)return lower(statement.expression);
        if(ts.isIfStatement(statement)) {
          const condition=lower(statement.expression);
          if(expressionType(condition)!=="boolean")return fail(statement);
          const outer=new Map(locals);
          const rest=()=>{
            const inner=new Map(locals);
            locals.clear();
            for(const [name,value] of outer)locals.set(name,value);
            try{return block(statements.slice(index+1),fallback);}
            finally{locals.clear();for(const [name,value] of inner)locals.set(name,value);}
          };
          const branch=(value:ts.Statement)=>block(ts.isBlock(value)?value.statements:[value],rest);
          const yes=branch(statement.thenStatement),no=statement.elseStatement?branch(statement.elseStatement):rest();
          if(expressionType(yes)!==expressionType(no))return fail(statement);
          return {condition,yes,no};
        }
        return fail(statement);
      }
      return fallback?fallback():fail(body);
    } finally {
      locals.clear();
      for(const [name,value] of saved)locals.set(name,value);
    }
  }
  const parsed = ts.isBlock(body)?block(body.statements):lower(body);
  if (expressionType(parsed) !== expected) return fail(body);
  return parsed;
}

type CachedPredicate = ((state: AnimationContext) => number | boolean) & {
  $visualExpression?: Expr;
};
export function normalizeVisualPredicates(
  entity: EntityPlan,
  resolveConstant?: (name: string) => unknown,
) {
  function compile(predicate: AnimationPredicate | undefined) {
    if (predicate) {
      if (typeof predicate !== "function")
        throw Error("Animation condition must be a TS predicate");
      if ("$actionChannel" in predicate && predicate.$actionChannel !== "main") return;
      if (isVisualProperty(predicate)) return;
      Object.defineProperty(predicate, "$visualExpression", {
        value: parseVisualPredicate(predicate, resolveConstant),
        configurable: true,
      });
    }
  }
  function numeric(value: VisualNumber | undefined) {
    if (typeof value === "function" && !isVisualProperty(value))
      Object.defineProperty(value, "$visualExpression", {
        value: parseVisualPredicate(value, resolveConstant, "number"),
        configurable: true,
      });
  }
  function compileMaterial(material: EntityMaterial | undefined) {
    for (const value of material?.tint ?? []) numeric(value);
    for (const value of [...(material?.uv?.offset ?? []), ...(material?.uv?.scale ?? [])])
      numeric(value);
  }
  for (const value of Object.values(entity.client?.parameters ?? {})) numeric(value);
  for (const clip of Object.values(entity.client?.clips ?? {})) {
    for (const chain of clip.chains ?? []) {
      numeric(chain.forward);
      numeric(chain.down);
      numeric(chain.weight);
    }
    for (const track of clip.tracks) for (const key of track.keys) for (const value of [...key.value,...(key.before??[])]) numeric(value);
  }
  const poses = [
    ...Object.values(entity.stateMachine?.states ?? {}).map((state) => state.animation),
    ...Object.values(entity.parallelActions ?? {}).map(action => action.state.animation),
    ...Object.values(entity.client?.controller?.states ?? {}),
    ...Object.values(entity.client?.controllers ?? {}).flatMap(controller=>Object.values(controller.states)),
  ];
  for (const pose of poses)
    for (const playback of pose?.play ?? [])
      if (typeof playback !== "string") {
        compile(playback.when);
        numeric(playback.weight);
      }
  for (const state of [
    ...Object.values(entity.client?.controller?.states ?? {}),
    ...Object.values(entity.client?.controllers ?? {}).flatMap(controller=>Object.values(controller.states)),
  ])
    for (const transition of state.transitions ?? []) compile(transition.when);
  for (const condition of Object.values(entity.client?.render?.visibility ?? {}))
    compile(condition);
  compileMaterial(entity.client?.render?.material);
  for (const layer of entity.client?.render?.layers ?? []) {
    compile(layer.when);
    compileMaterial(layer.material);
    for (const variant of layer.variants ?? []) compile(variant.when);
  }
}

/** Inline existing animation inputs into a compiler-owned formula. Fold static poses for server rigs. */
export function visualFormula<K extends string>(
  inputs: Record<K, VisualNumber>,
  formula: (values: Record<K, number>) => number,
): VisualNumber {
  const expressions = new Map<string, Expr>();
  let constant = true;
  for (const key of Object.keys(inputs) as K[]) {
    const input = inputs[key];
    if (typeof input === "number") {
      if (!Number.isFinite(input)) throw Error("Invalid visual input: " + key);
      expressions.set(key, { value: input });
    } else {
      if (typeof input !== "function") throw Error("Missing visual input: " + key);
      constant = false;
      expressions.set(key, (input as CachedPredicate).$visualExpression ?? parseVisualPredicate(input, undefined, "number"));
    }
  }
  if (constant) return formula(inputs as Record<K, number>);
  const expression = parseVisualPredicate(formula as unknown as (state: AnimationContext) => number,
    undefined, "number", expressions);
  return Object.assign((state: AnimationContext) => {
    const values = {} as Record<K, number>;
    for (const key of Object.keys(inputs) as K[]) {
      const input = inputs[key];
      values[key] = typeof input === "number" ? input : input(state);
    }
    return formula(values);
  }, { $visualExpression: expression });
}

/** Server hit tests may depend on the shared clip clock, never on a viewer's state. */
export function clockSampler(value: VisualNumber): (elapsed: number) => number {
  if (typeof value === "number") return () => value;
  const expression = (value as CachedPredicate).$visualExpression ?? parseVisualPredicate(value, undefined, "number");
  function compile(node: Expr): (t: number) => number {
    if ("value" in node && typeof node.value === "number") {
      const n = node.value;
      return () => n;
    }
    if ("field" in node && node.field === "elapsed") return t => t;
    if ("call" in node) {
      const fn = Math[node.call as keyof Math] as (...args: number[]) => number;
      const args = node.args.map(compile);
      return t => fn(...args.map(arg => arg(t)));
    }
    if ("condition" in node) {
      const condition = compile(node.condition), yes = compile(node.yes), no = compile(node.no);
      return t => condition(t) ? yes(t) : no(t);
    }
    if ("op" in node) {
      const a = compile(node.left), b = compile(node.right);
      switch (node.op) {
        case "+": return t => a(t) + b(t);
        case "-": return t => a(t) - b(t);
        case "*": return t => a(t) * b(t);
        case "/": return t => a(t) / b(t);
        case "%": return t => a(t) % b(t);
        case "==": return t => Number(a(t) === b(t));
        case "!=": return t => Number(a(t) !== b(t));
        case "&&": return t => a(t) && b(t);
        case "||": return t => a(t) || b(t);
        case "<": return t => Number(a(t) < b(t));
        case ">": return t => Number(a(t) > b(t));
        case "<=": return t => Number(a(t) <= b(t));
        case ">=": return t => Number(a(t) >= b(t));
      }
    }
    throw Error("Model hitboxes only support constants and elapsed clip time");
  }
  return compile(expression);
}

/** The same checked condition lowers to native Molang or Java. No JS runs on clients. */
export function visualCondition(
  predicate: AnimationPredicate | undefined,
  entity: EntityPlan,
  namespace: string,
  target: VisualTarget,
  inController = true,
) {
  if (!predicate) return target === "java" ? "true" : "1.0";
  if ("$actionChannel" in predicate && typeof predicate.$actionChannel === "string" &&
      predicate.$actionChannel !== "main" && "$action" in predicate && typeof predicate.$action === "string") {
    const channel = predicate.$actionChannel, name = predicate.$action;
    return target === "java"
      ? `java.util.Objects.equals(actionState.apply(entity,${JSON.stringify(channel)}),${JSON.stringify(name)})`
      : `query.property('${namespace}:${actionProperty(channel)}') == ${nativeStateId(name)}`;
  }
  const expression =
    (predicate as CachedPredicate).$visualExpression ?? parseVisualPredicate(predicate);
  return emitVisualExpression(expression, entity, namespace, target, inController);
}

export function visualNumber(
  value: VisualNumber,
  entity: EntityPlan,
  namespace: string,
  target: VisualTarget,
  inController = true,
  unitInterval = false,
  clock: "state" | "clip" = "state",
) {
  if (typeof value === "number" && !Number.isFinite(value))
    throw Error("Visual number must be finite");
  const expression =
    typeof value === "number"
      ? { value }
      : ((value as CachedPredicate).$visualExpression ??
        parseVisualPredicate(value, undefined, "number"));
  if (expressionType(expression) !== "number") throw Error("Expected numeric visual expression");
  const result = emitVisualExpression(expression, entity, namespace, target, inController, clock);
  return unitInterval
    ? target === "java"
      ? `clampVisual(${result})`
      : `math.clamp(${result},0,1)`
    : result;
}

function emitVisualExpression(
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
