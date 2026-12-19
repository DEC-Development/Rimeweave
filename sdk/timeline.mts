export interface TimelineCue<T> {
  readonly tick: number;
  readonly value: T;
}

/** Ordered, typed cues for music, scripted scenes, or effects in game time. */
export function defineTimeline<T>(duration: number, cues: readonly TimelineCue<T>[]) {
  if (!Number.isSafeInteger(duration) || duration < 1) throw Error("Invalid timeline duration");
  function validateTick(tick: number) {
    if (!Number.isSafeInteger(tick) || tick < 0 || tick > duration) throw Error("Invalid timeline position");
  }
  const ordered = Object.freeze(cues.map(cue => {
    validateTick(cue.tick);
    return Object.freeze({ tick: cue.tick, value: cue.value });
  }).sort((a, b) => a.tick - b.tick));
  return {
    duration,
    cues: ordered,
    player() {
      let position = 0, next = 0, playing = false;
      function seek(tick: number) {
        validateTick(tick);
        position = tick;
        let start = 0, end = ordered.length;
        while (start < end) {
          const middle = Math.floor((start + end) / 2);
          if (ordered[middle].tick < tick) start = middle + 1;
          else end = middle;
        }
        next = start;
      }
      return {
        get position() { return position; },
        get playing() { return playing; },
        get finished() { return position === duration && next === ordered.length; },
        play() {
          if (position === duration && next === ordered.length) seek(0);
          playing = true;
        },
        pause() { playing = false; },
        stop() { playing = false; seek(0); },
        seek,
        /** Consume all cues crossed by this update, including those at its starting position. */
        advance(ticks: number): readonly TimelineCue<T>[] {
          if (!Number.isSafeInteger(ticks) || ticks < 0) throw Error("Invalid timeline advance");
          if (!playing) return [];
          position += Math.min(ticks, duration - position);
          const start = next;
          while (next < ordered.length && ordered[next].tick <= position) next++;
          if (position === duration) playing = false;
          return ordered.slice(start, next);
        },
      };
    },
  };
}
