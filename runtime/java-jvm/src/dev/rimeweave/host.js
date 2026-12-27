(() => {
  let now = 0,
    nextId = 1;
  const timers = new Map();
  function entity(id, typeId) {
    return {
      id,
      typeId,
      get state() {
        return __bridge.entityState(id) ?? undefined;
      },
      triggerEvent(event) {
        __bridge.entityEvent(id, event.includes(":") ? event : typeId.split(":")[0] + ":" + event);
      },
    };
  }
  globalThis.__rimeweaveNative = {
    events: {
      supports: (name) => __bridge.supportsEvent(name),
      watch: (name, enabled) => __bridge.watchEvent(name, enabled),
    },
    world: {
      __game: (operation, args) => __bridge.game(operation, args),
      __entityHandle: (id, type, name) =>
        Object.assign(
          entity(id, type),
          name === undefined
            ? {}
            : {
                name,
                sendMessage: (s) => __bridge.playerMessage(id, s),
                runCommand: (s) => __bridge.playerCommand(id, s),
              },
        ),
      spawnParticle: (effect, pos, variables) =>
        __bridge.spawnParticle(
          effect,
          pos.x,
          pos.y,
          pos.z,
          pos.dimension,
          JSON.stringify(variables),
        ),
      spawnEntity: (type, pos) =>
        entity(__bridge.spawnEntity(type, pos.x, pos.y, pos.z, pos.dimension), type),
      getEntities: (type) => __bridge.entityIds(type).map((id) => entity(id, type)),
      __held: (player, hand) => __bridge.held(player, hand),
      __changeHeld: (player, hand, amount, repair) =>
        __bridge.changeHeld(player, hand, amount, repair),
      __hud: (player, frame) => __bridge.sendHud(player, frame),
      __equipment: (slots) => __bridge.equipment(slots),
      __contentEvents: () => __bridge.contentEvents(),
      __watchContentEvents: (enabled) => __bridge.watchContentEvents(enabled),
      __entityEvents: (id) => __bridge.entityEvents(id),
      __watchEntityEvents: (type, enabled) => __bridge.watchEntityEvents(type, enabled),
      sendMessage: (s) => __bridge.sendMessage(s),
      getPlayers: () => {
        const snapshots = __bridge.players(),
          a = [];
        for (let i = 0; i < snapshots.length; i += 2) {
          const id = snapshots[i],
            name = snapshots[i + 1];
          a.push({
            id,
            name,
            sendMessage: (s) => __bridge.playerMessage(id, s),
            runCommand: (s) => __bridge.playerCommand(id, s),
          });
        }
        return a;
      },
    },
    system: {
      runInterval: (f, n) => {
        if (typeof f !== "function" || !Number.isInteger(n) || n < 1)
          throw Error("Invalid interval");
        let id = nextId++;
        timers.set(id, { f, n, next: now + n });
        return id;
      },
      clearRun: (id) => timers.delete(id),
    },
  };
  globalThis.__tick = (dispatchTick) => {
    if (dispatchTick) globalThis.__rimeweaveDispatch("system.tick", "");
    now++;
    for (const [id, t] of [...timers])
      if (timers.get(id) === t && t.next <= now) {
        t.next = now + t.n;
        t.f();
      }
  };
})();
