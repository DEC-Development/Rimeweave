(() => {
  const call = (operation, value) => JSON.parse(__rimeCall(operation, JSON.stringify(value)));
  let tick = 0, next = 1;
  const timers = new Map();
  globalThis.__rimeweaveNative = {
    world: {
      getPlayers: () => call("players", null).map(p => ({
        id: p.id, name: p.name,
        sendMessage: message => call("message", {id: p.id, message}),
        runCommand: command => call("command", {id: p.id, command})
      })),
      sendMessage: message => call("broadcast", {message})
    },
    system: {
      runInterval: (callback, interval) => {
        if (typeof callback !== "function" || !Number.isInteger(interval) || interval < 1) throw Error("Invalid interval");
        const id = next++; timers.set(id, {callback, interval, due: tick + interval}); return id;
      },
      clearRun: id => timers.delete(id)
    }
  };
  globalThis.__rimeweaveTick = () => {
    tick++;
    for (const [id, timer] of [...timers]) if (timers.get(id) === timer && timer.due <= tick) {
      timer.due = tick + timer.interval; timer.callback();
    }
  };
})();
