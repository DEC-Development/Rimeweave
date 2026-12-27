import type { VisualVector } from "../../../../sdk/entity-visuals.mts";
import { vector, zero, type ModelBone } from "../../../compiler/entities/visuals.mts";
import { javaFloat as f, javaFloats as floats } from "./entity-animation.mts";
import { faceMesh } from "./face-mesh.mts";

// Bedrock -> Blockbench and Blockbench -> ModelPart both negate X/Y angles.
// The signs cancel for static geometry. ModelPart applies X, then Y, then Z.
function restPose(offset: number[], rotation: VisualVector) {
  const angles = rotation.map((degrees) => (degrees * Math.PI) / 180);
  return `PartPose.offsetAndRotation(${floats([...offset, ...angles])})`;
}

export function modelGeometry(bones: readonly ModelBone[], width: number, height: number) {
  const names = new Map(bones.map((bone, i) => [bone.name, i]));
  const source: string[] = [],
    done = new Set<string>(),
    visiting = new Set<string>(),
    fields: string[] = [],
    assignments: string[] = [],
    boneDraws: string[] = [];
  const path = (bone: ModelBone): string =>
    bone.parent
      ? `${path(bones[names.get(bone.parent)!])}.getChild(${JSON.stringify(bone.name)})`
      : `root.getChild(${JSON.stringify(bone.name)})`;
  function emit(bone: ModelBone) {
    if (done.has(bone.name)) return;
    if (visiting.has(bone.name)) throw Error("Cyclic entity bone hierarchy");
    visiting.add(bone.name);
    const parent = bone.parent ? bones[names.get(bone.parent)!] : undefined;
    if (bone.parent && !parent) throw Error("Missing entity parent: " + bone.parent);
    if (parent) emit(parent);
    const n = names.get(bone.name)!,
      pivot = bone.pivot ?? zero,
      rotation = bone.rotation ?? zero,
      basePivot = parent?.pivot ?? zero;
    if (!vector(pivot, 3) || !vector(rotation, 3))
      throw Error("Invalid bone transform: " + bone.name);
    const local = [
      pivot[0] - basePivot[0],
      (parent ? basePivot[1] : 24) - pivot[1],
      pivot[2] - basePivot[2],
    ];
    source.push(
      `PartDefinition bone${n}=${parent ? `bone${names.get(parent.name)}` : "mesh.getRoot()"}.addOrReplaceChild(${JSON.stringify(bone.name)},CubeListBuilder.create(),${restPose(local, rotation)});`,
    );
    fields.push(`private final ModelPart part${n};`);
    assignments.push(`part${n}=${path(bone)};`);
    const draws: string[] = [];
    for (const [i, cube] of (bone.cubes ?? []).entries()) {
      if (
        !vector(cube.origin, 3) ||
        !vector(cube.size, 3) ||
        cube.size.some((v) => v < 0) ||
        !cube.uv
      )
        throw Error("Invalid model cube: " + bone.name);
      // A rotated cube without an explicit pivot turns about its own center.
      const p = cube.pivot ?? (cube.rotation ? cube.origin.map((n, i) => n + cube.size[i] / 2) : pivot),
        r = cube.rotation ?? zero;
      if (!vector(p, 3) || !vector(r, 3) || !Number.isFinite(cube.inflate ?? 0))
        throw Error("Invalid cube transform: " + bone.name);
      const pos = [p[0] - pivot[0], pivot[1] - p[1], p[2] - pivot[2]],
        o = [cube.origin[0] - p[0], p[1] - cube.origin[1] - cube.size[1], cube.origin[2] - p[2]],
        name = `cube${n}_${i}`,
        child = `rw_cube_${i}`,
        mirror = cube.mirror ?? bone.mirror ?? false;
      if (bones.some((b) => b.parent === bone.name && b.name === child))
        throw Error("Reserved cube child name: " + child);
      let builder = "CubeListBuilder.create()";
      if (Array.isArray(cube.uv)) {
        if (cube.uv.length !== 2 || !cube.uv.every(Number.isFinite))
          throw Error("Invalid entity box UV: " + bone.name);
        // ModelPart derives box UVs from the dimensions before deformation. Bedrock
        // uses whole texels, so grow the floored box symmetrically to its actual size.
        const size = cube.size.map(Math.floor),
          extra = cube.size.map((n, axis) => (n - size[axis]) / 2),
          origin = o.map((n, axis) => n + extra[axis]),
          inflate = cube.inflate ?? 0,
          deformation = extra.some(Boolean) ? floats(extra.map((n) => n + inflate)) : f(inflate);
        // CubeListBuilder accepts whole texels for a box UV origin.
        builder += `.texOffs(${cube.uv.map(Math.round).join(",")}).mirror(${mirror}).addBox(${floats([...origin, ...size])},new CubeDeformation(${deformation}))`;
        draws.push(`${name}.render(stack,consumer,light,overlay,color);`);
      } else {
        const mesh = faceMesh(cube, o, width, height, mirror)!,
          meshName = `MESH_${n}_${i}`;
        // A single <clinit> cannot hold all vertex literals of a large per-face model.
        fields.push(`private static final float[] ${meshName}=build${meshName}();
          private static float[] build${meshName}(){return new float[]{${floats(mesh)}};}`);
        draws.push(
          `stack.pushPose();${name}.translateAndRotate(stack);drawMesh(stack,consumer,${meshName},light,overlay,color);stack.popPose();`,
        );
      }
      source.push(
        `bone${n}.addOrReplaceChild("${child}",${builder},${restPose(pos, r)});`,
      );
      fields.push(`private final ModelPart ${name};`);
      assignments.push(`${name}=part${n}.getChild("${child}");`);
    }
    const children = bones
      .filter((b) => b.parent === bone.name)
      .map((b) => `renderBone${names.get(b.name)}(stack,consumer,light,overlay,color,mask);`);
    boneDraws.push(
      `private void renderBone${n}(PoseStack stack,VertexConsumer consumer,int light,int overlay,int color,boolean[] mask){stack.pushPose();part${n}.translateAndRotate(stack);if(mask[${n}]&&visible[${n}]){${draws.join("\n")}}${children.join("\n")}stack.popPose();}`,
    );
    visiting.delete(bone.name);
    done.add(bone.name);
  }
  bones.forEach(emit);
  const rootDraw = bones
    .filter((b) => !b.parent)
    .map((b) => `renderBone${names.get(b.name)}(stack,consumer,light,overlay,color,mask);`)
    .join("\n");
  return { names, source, fields, assignments, boneDraws, rootDraw };
}
