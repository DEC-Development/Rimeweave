type Options = Record<string, unknown>;

// Keep synchronous hooks synchronous. An async hook must finish before the next one starts.
function sequence(steps: Function[], last: unknown) {
  return (...args: unknown[]) => {
    function run(index: number): unknown {
      for (; index < steps.length; index++) {
        const value = steps[index](...args);
        if (value && typeof value.then === "function")
          return Promise.resolve(value).then(() => run(index + 1));
      }
      return typeof last === "function" ? last(...args) : last;
    }
    return run(0);
  };
}

/** Traits contribute hooks only. A definition still overrides its base's ordinary fields. */
export function applyTraits(
  entity: boolean,
  definition: Options,
  inherited: unknown,
  own: unknown,
) {
  if (inherited === undefined && own === undefined) return;
  const hooks = new Map<string, Function[]>();
  for (const list of [inherited, own]) {
    if (list === undefined) continue;
    if (!Array.isArray(list)) throw Error("Expected a list of traits: " + definition.id);
    for (const trait of list) {
      const methods = entity ? trait?.on : trait;
      if (!methods || typeof methods !== "object" || Array.isArray(methods))
        throw Error("Expected trait hooks: " + definition.id);
      for (const [key, fn] of Object.entries(methods)) {
        if (
          typeof fn !== "function" ||
          !(entity
            ? /^(load|unload|hit|hurt|tick|interact|change)$/.test(key)
            : /^(on|before|after)[A-Z]/.test(key))
        )
          throw Error("Invalid trait hook: " + key);
        const steps = hooks.get(key) ?? [];
        steps.push(fn);
        hooks.set(key, steps);
      }
    }
  }
  const target = entity ? { ...(definition.on as Options) } : definition;
  for (const [key, steps] of hooks) {
    const last = target[key];
    target[key] = steps.length === 1 && last === undefined ? steps[0] : sequence(steps, last);
  }
  if (entity) definition.on = target;
  delete definition.traits;
}
