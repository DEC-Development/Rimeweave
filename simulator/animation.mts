export type Frame = { time: number; mode: number; pre: number[]; post: number[] };
export type Track = { bone: string; channel: string; keys: Frame[] };
export type Clip = {
  id: string;
  duration: number;
  loop: boolean;
  tracks: Track[];
  partial: boolean;
};
