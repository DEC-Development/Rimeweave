"""Bake the extracted scene into standard Rimeweave assets and both function dialects."""
from pathlib import Path
from collections import defaultdict, Counter
from itertools import product
from math import floor,ceil,cos,sin,pi,prod
import gzip,json, hashlib, random, struct,zlib
project=Path(__file__).resolve().parents[1]
root=project/'.rimeweave/project'
scene=json.loads(gzip.decompress((project/'scene.json.gz').read_bytes()))
def save(name,data):
    p=root/name
    p.parent.mkdir(parents=True,exist_ok=True)
    if isinstance(data,bytes):p.write_bytes(data)
    else:p.write_text(data if isinstance(data,str) else json.dumps(data,ensure_ascii=False,separators=(',',':')),encoding='utf8')
rng=random.Random(121)
from materials import tile
from geometry import cubes
from terrace import clearing, terrace
pages=[]
def page_for(parts):
    names=sorted({tile(p[-1]) for p in parts})
    if len(names)>16:raise ValueError(names)
    choices=[(len(set(names)-set(p)),i) for i,p in enumerate(pages) if len(set(names)|set(p))<=16]
    if not choices:pages.append(names);return len(pages)-1
    i=min(choices)[1]
    pages[i].extend(n for n in names if n not in pages[i])
    return i
cells=defaultdict(list)
boards=defaultdict(set)
deck=defaultdict(list)
web_floors={}
labels=defaultdict(Counter)
models={};defs=[];world={};info={}
groups={'01':'建筑','02':'窗框','03':'书阁','04':'咖啡吧','05':'卡座','06':'门廊','09':'吊灯','10':'石灯','12':'屋顶','13':'中庭','14':'绿墙','15':'机组','16':'靶场','18':'饮水机','19':'盥洗室','20':'储物间','21':'花架','23':'月藤'}
def put(p,name):world[p]='deccoffee:'+name
def register(name,title,parts,collide=True,light=0,show=False,solid_top=None):
    page=page_for(parts)
    textured=[(*part[:6],tile(part[6])) for part in parts]
    geo=dict(description=dict(identifier='geometry.deccoffee.'+name,texture_width=64,texture_height=64),bones=[dict(name='base',pivot=[0,0,0],cubes=list(cubes(textured,pages[page])))])
    save('assets/models/block/'+name+'.geo.json',{'format_version':'1.12.0','minecraft:geometry':[geo]})
    box=False
    if collide:
        # The largest structural member gives one conservative cross-platform collision box.
        best=max(parts,key=lambda v:prod(v[3:6]) if not v[-1].startswith(('Moonvine','Bell','Spruce ')) else -1)
        box={'from':[floor(v) for v in best[:3]],'to':[ceil(round(v+w,5)) for v,w in zip(best[:3],best[3:6])]}
    if solid_top is not None:
        box={'from':[0,0,0],'to':[16,solid_top,16]}
    meta=dict(id=name,displayName=title,texture='textures/block/sheet_'+str(page),model=dict(geometry='models/block/'+name+'.geo.json'),creative='building' if show else False,dropsSelf=False,collision=box,light=light)
    defs.append('defineBlock('+json.dumps(meta,ensure_ascii=False,separators=(',',':'))+');')
    info[name]=[title,box,light,page]
def split(lo,hi,mat,g,label,web_board=False):
    precision=128 if label=='Letter' else 32
    pairs=[]
    for a,b in zip(lo,hi):
        a,b=round(a*precision),round(b*precision)
        if a==b:b+=1
        pairs.append((a,b))
    for p in product(*(range(a//precision,(b-1)//precision+1) for a,b in pairs)):
        l=[max(0,a-i*precision)*16/precision for i,(a,b) in zip(p,pairs)]
        d=[min(16,(b-i*precision)*16/precision)-s for i,(a,b),s in zip(p,pairs,l)]
        part=(*l,*d,mat)
        if web_board:
            deck[p].append(part)
            continue
        cells[p].append(part)
        if label in ('Smoked oak • floorboard','Loft parquet'):
            boards[p].add(part)
        labels[p][g]+=1
for lo,hi,m,g,n in scene['boxes']:
    if n=='Letter' and g=='06' and m=='Black vitreous enamel':
        lo[0]+=.032;hi[0]+=.032
    if m in ('Window • low iron','Smoked bronze glass'):
        # Keep lines of sight through glazing on all six opaque block backends.
        axis=0 if hi[0]-lo[0]>hi[2]-lo[2] else 2
        hi[axis]=lo[axis]+.035
    if n in ('Smoked oak • floorboard','Loft parquet'):
        # Snap neighboring board edges to the same row for the web renderer.
        # The shader integrates the seam over a pixel instead of tracing through a slit.
        pitch,offset=(.2,0) if n=='Loft parquet' else (10/51,-5)
        row=round((lo[2]-offset)/pitch)
        split([*lo[:2],offset+row*pitch],[*hi[:2],offset+(row+1)*pitch],m,g,n,True)
        lo[2]+=.009;hi[2]-=.009
    split(lo,hi,m,g,n)
for x,y,z,s,m in scene['foliage']:
    p=x//s,y//s,z//s
    if s==2:continue
    if p not in cells and (abs(p[0])>10 or abs(p[2])>6):continue
    size=3 if m.startswith(('Bell','Nectar')) else 4
    cells[p].append((x%s*4,y%s*4,z%s*4,size,size,size,m))
    labels[p]['23']+=1
for p,parts in sorted(cells.items()):
    if p[1]==-1 and not any(a==c==16 and b>=6 for x,y,z,a,b,c,m in parts):
        parts.append((0,0,0,16,6,16,'Damp humus'))
    parts=sorted(set(parts))
    group=labels[p].most_common(1)[0][0]
    name='piece_'+hashlib.sha1(repr(parts).encode()).hexdigest()[:12]
    if name not in info:
        glow=any(t[-1].startswith(('Opal','Blackbody','Nectar')) for t in parts)
        collision=any(prod(t[3:6])>24 and not t[-1].startswith(('Bell','Spruce ','Moonvine','Old vine','Nectar')) for t in parts)
        register(name,groups.get(group,'庭院')+' · '+name[6:10],parts,collision,13 if glow else 0)
    if p in boards:
        web_parts=sorted((set(parts)-boards[p])|set(deck[p]))
        page=pages[info[name][3]]
        textured=[(*part[:6],tile(part[6])) for part in web_parts]
        web_floors[name]=list(cubes(textured,page))
    put(p,name)
print('architecture',len(info),'models',len(world),'cells',sum(len(x) for x in cells.values()),'parts')
for name,title,m in [('soil','林下土','Damp humus'),('moss','苔原','Meadow moss'),('path','松针径','Needle litter'),('creek','溪水','Tea coloured stream'),('rock','溪石','River basalt')]:
    register(name,title,[(0,0,0,16,5 if name=='creek' else 7,16,m)],show=True)
for i in range(4):
    register('bough'+str(i),'云杉枝叶 '+str(i+1),[(0,4,1,16,7,14,'Spruce '+str(i)),(2,0,3,10,15,9,'Spruce '+str((i+1)%4)),(5,2,0,9,7,16,'Spruce '+str(i))],False,show=True)
register('stem','云杉树干',[(5,0,5,6,16,6,'Spruce bark')],show=True)
for name,title,m in [('fern','溪畔蕨','Spruce 3'),('lily','睡莲','Bell • pearl'),('bloom','杜鹃','Azalea'),('fungus','夜光菇','Foxfire'),('stone','卵石','River basalt'),('reed','芦苇','Spruce 4')]:
    parts=[(0,0,0,16,5 if name=='lily' else 7,16,'Tea coloured stream' if name=='lily' else 'Meadow moss')]
    if name=='stone':parts.extend([(1,7,3,8,3,6,m),(9,7,8,5,2,7,m)])
    elif name=='lily':parts.extend([(2,5,2,12,1,10,'Spruce 2'),(6,6,5,4,2,4,m)])
    elif name=='fungus':parts.extend([(7,7,7,2,5,2,'Stipe'),(5,12,5,6,2,6,m)])
    else:
        for j in range(6):
            a=j*pi/3;parts.append((6+round(4*cos(a)),7,6+round(4*sin(a)),3,4+j%3*2,3,'Spruce '+str(2+j%3)))
        if name=='bloom':parts.append((6,10,6,5,5,5,m))
    register(name,title,parts,True,7 if name=='fungus' else 0,True)
terrain={(x,z):y for x,z,y in scene['terrain']}
for x,z in product(range(-54,56),range(-50,51)):
    if (x,-1,z) in cells:continue
    y=terrain.get((x,z),-.6)
    put((x,-1,z),'creek' if y<-.735 else 'path' if rng.random()<.11 else 'moss')
for l,h,n,m in scene['ground']:
    x,_,z=[floor((a+b)*.5) for a,b in zip(l,h)]
    p=x,-1,z
    if p in cells:continue
    name={'Gravel':'stone','Bank cobble':'stone','Lily pad':'lily','Water lily':'lily','Rush':'reed','Bulrush':'reed','Worn ford':'rock','Azalea':'bloom'}.get(n,'fern')
    if world.get(p)=='deccoffee:creek' and name not in ('lily','rock'):continue
    put(p,name)
for x,y,z,s,m in scene['foliage']:
    p=x//s,-1,z//s
    if s==2 and p not in cells and world.get(p)!='deccoffee:creek':put(p,'fungus' if m in ('Foxfire','Honeycap') else 'fern')
# Record the original cell when a tree in the clearing grows. Running the full
# seeded forest pass preserves the placement of every tree beyond the courtyard.
restore={}
def grow(pos,name):
    if remove:restore.setdefault(pos,world.get(pos))
    else:restore.pop(pos,None)
    put(pos,name)
for l,h,m in scene['trees']:
    x,z=[floor((l[i]+h[i])/2) for i in (0,2)]
    remove=clearing(x,z)
    if m=='Spruce bark':
        for y in range(0,ceil(h[1])):
            if (x,y,z) not in cells:grow((x,y,z),'stem')
        # Separate clear stems in the source share neighboring crowns.
        # Cap exposed trunks at the crown outline after grid snapping.
        for y in range(max(3,ceil(h[1])-4),ceil(h[1])+1):
            for dx,dz in ((0,0),(1,0),(-1,0),(0,1),(0,-1)):
                if y==ceil(h[1]) and (dx or dz):continue
                p=x+dx,y,z+dz
                if p not in world and not (-8<=p[0]<8 and -5<=p[2]<5):grow(p,'bough'+str((x+y+z+dx+dz)%4))
        if (x,-1,z) not in cells:grow((x,-1,z),'soil')
    else:
        radius=(h[0]-l[0]+h[2]-l[2])/4
        bottom=max(2,round(l[1]));top=ceil(h[1])
        for y in range(bottom,top):
            r=max(.45,radius*((top-y)/(top-bottom))**.76*(.72 if y%3==0 else 1))
            for dx,dz in product(range(-ceil(r),ceil(r)+1),repeat=2):
                p=x+dx,y,z+dz
                if p in world or (-8<=p[0]<8 and -5<=p[2]<5) or (8<=p[0]<19 and -3<=p[2]<=3 and y<10) or (dx*dx+dz*dz)>r*r*rng.uniform(.7,1.2):continue
                grow(p,'bough'+str(rng.randrange(4)))
for pos,original in restore.items():
    if original is None:world.pop(pos,None)
    else:world[pos]=original
site=terrace(world,register,put)
save('rimeweave.json',json.loads((project/'rimeweave.json').read_text()))
save('tsconfig.json',{'extends':'../../tsconfig.json','include':['src']})
save('src/main.mts','import "./models.mts";\n'+(project/'src/main.mts').read_text(encoding='utf8'))
save('src/models.mts','import { defineBlock } from "@dec-development/rimeweave/block";\n'+'\n'.join(defs)+'\n')
blocks=[dict(x=x,y=y,z=z,id=v,group='cafe' if (x,y,z) in cells or (x,y,z) in site else 'land' if y==-1 else 'forest_west' if x<0 else 'forest_east') for (x,y,z),v in sorted(world.items())]
# Align the walking lane with both the counter aisle and the open door.
save('assets/wiki/world.json',dict(version=1,placement=True,spawn=dict(x=4.9,y=-.0625,z=.875),camera=dict(x=17,y=5.7,z=2.9),blocks=blocks))
for old in (root/'assets/models/block').glob('piece_????????????.geo.json'):
    if old.name.split('.')[0] not in info and old.is_file() and not old.is_symlink():old.unlink()
save('web/meta.json',info)
save('web/pages.json',pages)
save('web/floors.json',web_floors)
print('world',len(world),len(defs),Counter(world.values()).most_common(19))
