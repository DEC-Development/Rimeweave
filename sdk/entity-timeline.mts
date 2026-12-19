import type { EntityState } from "./entity-plan.mts";

/** Stable internal event names shared by the runtime and native backends. */
export function animationCueEvent(state: string, index: number) {
  return `rw_cue_${state}_${index}`;
}

export function nativeAnimationCues(state: EntityState | undefined) {
  return (state?.timeline ?? state?.animation?.cues ?? [])
    .flatMap((cue, index) => (cue.run ? [{ tick: cue.tick, index, run: cue.run }] : []))
    .sort((a, b) => a.tick - b.tick || a.index - b.index);
}
