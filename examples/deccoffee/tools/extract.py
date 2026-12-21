"""Run in Blender, with --disable-autoexec. Only reads the open scene."""
import gzip,bpy, math, json, collections, random, re
from mathutils import Vector
from pathlib import Path
out=Path(__file__).resolve().parents[1]/'.rimeweave'
out.mkdir(exist_ok=True)
rng=random.Random(17)
def color(m):
    nodes=list(m.node_tree.nodes) if m.node_tree else []
    bs=next((n for n in nodes if n.type=='BSDF_PRINCIPLED'),None)
    ramp=next((n for n in nodes if n.type=='VALTORGB'),None)
    c=ramp.color_ramp.evaluate(.5) if ramp else bs.inputs['Base Color'].default_value if bs else m.diffuse_color
    return ''.join('%02x'%round(255*max(0,min(1,v))**(1/2.2)) for v in c[:3])
palette={m.name:color(m) for m in bpy.data.materials}
boxes=[]; trees=[]; terrain={}; foliage={}; ground=[]; counts=collections.Counter()
def point(p):return [p.x/.93,p.z*5/4.34,-p.y/.93]
def bounds(pts):
    return [[f(p[i] for p in pts) for i in range(3)] for f in (min,max)]
def add(lo,hi,mat,group,name):
    boxes.append([[round(v,5) for v in p] for p in (lo,hi)]+[mat,group,name])
def letters(o,mat,group):
    obj=o.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh=obj.to_mesh()
    mesh.calc_loop_triangles()
    verts=[point(o.matrix_world@v.co) for v in mesh.vertices]
    lo,hi=bounds(verts)
    depth=0 if hi[0]-lo[0]<hi[2]-lo[2] else 2
    width=2-depth
    scale=32 if hi[1]-lo[1]>.5 else 128
    mask=collections.defaultdict(set)
    for t in mesh.loop_triangles:
        a,b,c=[(verts[i][width]*scale,verts[i][1]*scale) for i in t.vertices]
        for y in range(math.floor(min(a[1],b[1],c[1])),math.ceil(max(a[1],b[1],c[1]))):
            hits=[u[0]+(y+.5-u[1])*(v[0]-u[0])/(v[1]-u[1]) for u,v in ((a,b),(b,c),(c,a)) if min(u[1],v[1])<=y+.5<max(u[1],v[1])]
            if len(hits)==2:mask[y].update(range(round(min(hits)),round(max(hits))))
    for y,cols in mask.items():
        while cols:
            x=min(cols); end=x
            while end in cols:cols.remove(end);end+=1
            l=lo.copy();h=hi.copy()
            l[width]=x/scale;h[width]=end/scale;l[1]=y/scale;h[1]=(y+1)/scale
            add(l,h,mat,group,'Letter')
    obj.to_mesh_clear()
for o in bpy.context.scene.objects:
    if o.type not in ('FONT','MESH') or o.hide_render:continue
    group=o.users_collection[0].name[:2];counts[group]+=1
    name=re.sub(r'\.\d+$','',o.name)
    mats=[s.material.name for s in o.material_slots if s.material]
    mat=mats[0]
    if o.type=='FONT' or name.startswith('Cast lettering'):
        letters(o,mat,group);continue
    m=o.matrix_world
    lo,hi=bounds([point(m@Vector(p)) for p in o.bound_box])
    if group=='07':
        trees.append([lo,hi,mat]);continue
    if name.startswith('River catchment'):
        for v in o.data.vertices:
            x,y,z=point(m@v.co)
            key=math.floor(x),math.floor(z)
            terrain.setdefault(key,[]).append(y)
        continue
    if name in ('Forest floor','Still water'):continue
    if group in ('23','24','25') or (len(mats)>1 and len(o.data.vertices)>5000):
        # Sample real face centroids at foliage resolution. Preserve blooms over leaves.
        for p in o.data.polygons:
            a=point(m@p.center); material=mats[p.material_index]
            step=4 if group!='25' else 2
            k=tuple(math.floor(v*step) for v in a)+(step,)
            if k not in foliage or material.startswith(('Bell','Foxfire','Nectar','Honeycap')):foliage[k]=material
        continue
    if name in ('Native groundcover','Gravel','Bank cobble','Fern patch','Bulrush','Rush','Lily pad','Water lily','Worn ford','Azalea'):
        ground.append([lo,hi,name,mat]);continue
    if name=='Vine':
        foliage[tuple(math.floor((l+h)*2) for l,h in zip(lo,hi))+(4,)]=mat;continue
    # Slender diagonal details follow the object's local long axis.
    spans=[hi[i]-lo[i] for i in range(3)]
    if max(spans)>.38 and sorted(spans)[1]>.19 and min(o.dimensions)<.13 and max(o.dimensions)>4*sorted(o.dimensions)[1] and sorted(abs(v) for v in m.col[max(range(3),key=lambda i:o.dimensions[i])].xyz)[1]>.02:
        axis=max(range(3),key=lambda i:o.dimensions[i]); n=math.ceil(max(spans)*6)
        vs=[Vector(p) for p in o.bound_box]
        low=min(v[axis] for v in vs);length=max(v[axis] for v in vs)-low
        for j in range(n):
            pts=[]
            for v in vs:
                v[axis]=low+length*(j+(v[axis]>low))/n
                pts.append(point(m@v))
            add(*bounds(pts),mat,group,name)
            vs=[Vector(p) for p in o.bound_box]
        continue
    add(lo,hi,mat,group,name)
data=dict(palette=palette,boxes=boxes,trees=trees,terrain=[[*k,sorted(v)[len(v)//3]] for k,v in terrain.items()],foliage=[[*k,v] for k,v in foliage.items()],ground=ground,counts=counts)
(out.parent/'scene.json.gz').write_bytes(gzip.compress(json.dumps(data).encode(),mtime=0))
print({k:len(v) for k,v in data.items()},counts)
