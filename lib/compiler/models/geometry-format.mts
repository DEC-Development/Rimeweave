/** Normalize both Bedrock geometry resource encodings to the common model representation. */
export function modelGeometries(document: unknown): unknown[] {
  if(!document||typeof document!=="object"||Array.isArray(document))return [];
  const value=document as Record<string,unknown>;
  if(Array.isArray(value["minecraft:geometry"]))return value["minecraft:geometry"];
  return Object.entries(value).flatMap(([identifier,raw])=>{
    if(!identifier.startsWith("geometry.")||!raw||typeof raw!=="object"||Array.isArray(raw))return [];
    const {texturewidth,textureheight,bones,...bounds}=raw as Record<string,unknown>;
    if(!Array.isArray(bones))return [];
    return [{description:{...bounds,identifier,texture_width:texturewidth??64,texture_height:textureheight??64},bones}];
  });
}
