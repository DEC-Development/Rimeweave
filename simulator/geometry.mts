import type { VisualVector } from "../sdk/entity-visuals.mts";
export type FaceName = "north" | "south" | "east" | "west" | "up" | "down";
export type FaceUv = {
  uv: readonly [number, number];
  uv_size?: readonly [number, number];
  material_instance?: string;
};
export type ModelCube = {
  origin: VisualVector;
  size: VisualVector;
  uv: readonly [number, number] | Partial<Record<FaceName, FaceUv>>;
  inflate?: number;
  mirror?: boolean;
  pivot?: VisualVector;
  rotation?: VisualVector;
};
export type ModelBone = {
  name: string;
  parent?: string;
  pivot?: VisualVector;
  rotation?: VisualVector;
  mirror?: boolean;
  cubes?: ModelCube[];
  locators?: Record<
    string,
    | VisualVector
    | { offset: VisualVector; rotation?: VisualVector; ignore_inherited_scale?: boolean }
  >;
};
export type ModelGeometry = {
  description: {
    identifier: string;
    texture_width: number;
    texture_height: number;
    [key: string]: unknown;
  };
  bones: ModelBone[];
};
