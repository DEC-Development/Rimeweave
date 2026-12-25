import { plants } from "./plants.mts";

export const sky = 86,
  water = 87;
// Texture indices 1..72 are the original side palette. Caps have separate slots.
const top: Record<number, number> = {
  3: 73,
  11: 74,
  13: 75,
  15: 76,
  17: 77,
  19: 78,
  21: 79,
  26: 80,
  52: 81,
  53: 82,
  55: 12,
  63: 83,
};
const bottom: Record<number, number> = { ...top, 3: 2, 26: 2, 52: 84, 53: 85 };

export const materials = {
  top,
  bottom,
  sky,
  rim: 0,
  cutout: new Set([9, 23, 24, 25]),
  plants: new Set(Object.values(plants)),
};
