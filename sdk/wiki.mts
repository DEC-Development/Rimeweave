/** Public documentation embedded in the offline Wiki. Do not include private notes. */
export interface WikiNotes {
  /** Human-readable heading for this entry. */
  readonly title?: string;
  /** Why this content exists and what the player should discover. */
  readonly intent?: string;
  /** Public author notes, caveats or balancing considerations. */
  readonly notes?: string;
  /** Ordered manual checks to perform in the game. */
  readonly steps?: readonly string[];
  /** Local animation name to preview first. */
  readonly animation?: string;
}
