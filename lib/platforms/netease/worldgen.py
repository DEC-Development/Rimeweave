# -*- coding: utf-8 -*-
# Generated ModSDK server module. Keep identical region and salt conventions in sdk/worldgen.
import math
import json
import mod.server.extraServerApi as api

NS = __NS__
REALMS = json.loads(__WORLDS__)
MASK = 0xffffffff

def clamp(v):
    return max(0., min(1., v))

def fade(v):
    return v*v*v*(v*(v*6-15)+10)

def mix(a,b,t):
    return a+(b-a)*t

def dist(x,z,a,b):
    return max(abs(x-a),abs(z-b))

class Terrain(object):
    def __init__(self, w, seed):
        self.w, self.t, self.dim = w, w['terrain'], w['number']
        self.key = 0
        for c in self.t.get('seed',str(seed))+':'+w['id']:
            self.key = (self.key*31+ord(c)) & MASK
        self.sea = self.t['sea']
        self.cache = {}

    def rand(self,x,z,k):
        a = (self.key ^ (x*0x1f1f1f1f) ^ (z*0x6c8e9cf5) ^ (k*0x9e3779b9)) & MASK
        a = ((a^(a>>16))*0x7feb352d)&MASK
        a = ((a^(a>>15))*0x846ca68b)&MASK
        return a^(a>>16)

    def noise(self,x,z,p,k):
        x,z = x/float(p*self.t['scale']),z/float(p*self.t['scale'])
        i,j = int(math.floor(x)),int(math.floor(z))
        u,v = x-i,z-j
        def dot(a,b):
            bits = self.rand(i+a,j+b,k)&7
            dx,dz = (u-a if bits&1 else a-u),(v-b if bits&2 else b-v)
            if bits&4: return dx+dz
            if bits&2: return v-b if bits&1 else b-v
            return dx
        return mix(mix(dot(0,0),dot(1,0),fade(u)),mix(dot(0,1),dot(1,1),fade(u)),fade(v))*1.55

    def raw(self,x,z):
        n=self.noise
        if self.t['warp']:x,z=x+n(x,z,86,14)*self.t['warp'],z+n(x,z,86,15)*self.t['warp']
        ridge=1-abs(n(x,z,102,3))
        river=1-fade(clamp(abs(n(x,z,160,4))/.075))
        h=self.sea+8+self.t['relief']*(n(x,z,205,1)*26+ridge**3*clamp(.46-n(x,z,125,2))*32+n(x,z,36,5)*5+n(x,z,12,6)*1.7)
        return max(6,min(180,mix(h,min(self.sea-3,h),river)))

    def biome(self,x,z,y):
        e=(y-self.sea-8)/32.
        a=self.noise(x,z,147,11)-e*.48
        b=self.noise(x,z,123,12)
        return min(self.w['biomes'],key=lambda v:(v['temperature']-a)**2+(v['moisture']-b)**2+(v['elevation']-e)**2)

    def candidate(self,i,rx,rz):
        key=(i,rx,rz)
        if key in self.cache:return self.cache[key]
        if len(self.cache)>512:self.cache.clear()
        self.cache[key]=None
        s=self.w['structures'][i]
        n,e=s['spacing']//16,(s['r']+s['blend']+16)//16
        if s.get('startingSite') and rx==0 and rz==0:
            c=(e+1)*16+8
            self.cache[key]=(c,c,max(self.sea+4,int(self.raw(c,c)+.5)),s['r'],s['blend'],s['variants'][0]['name'],0)
            return self.cache[key]
        rng=lambda j:self.rand(rx,rz,100+i*8+j)
        x=(rx*n+e+rng(0)%(n-2*e))*16+8
        z=(rz*n+e+rng(1)%(n-2*e))*16+8
        if rng(2)/4294967296.>=s['chance'] or dist(x,z,8,8)<=s['r']+s['blend']+14:return None
        h=int(self.raw(x,z)+.5)
        if h<=self.sea or (s['biomes'] and self.biome(x,z,h)['id'] not in s['biomes']):return None
        a=[-s['r'],0,s['r']]
        heights=[self.raw(x+u,z+v) for u in a for v in a]
        if max(heights)-min(heights)>s['maxSlope']:return None
        p=(x,z,h,s['r'],s['blend'],s['variants'][rng(3)%len(s['variants'])]['name'],rng(4)%4)
        self.cache[key]=p
        return p

    def sites(self,ox,oz):
        result=[]
        for i,s in enumerate(self.w['structures']):
            p=self.candidate(i,ox//s['spacing'],oz//s['spacing'])
            if not p or dist(ox+8,oz+8,p[0],p[1])>p[3]+p[4]+8:continue
            skip=False
            for j,a in enumerate(self.w['structures'][:i]):
                d=p[3]+p[4]+a['r']+a['blend']
                for u in range((p[0]-d)//a['spacing'],(p[0]+d)//a['spacing']+1):
                    for v in range((p[1]-d)//a['spacing'],(p[1]+d)//a['spacing']+1):
                        q=self.candidate(j,u,v)
                        if q and dist(q[0],q[1],p[0],p[1])<=d:skip=True
            if not skip:result.append(p)
        return result

    def column(self,x,z,sites):
        h=self.raw(x,z)
        if self.w.get('portal') and dist(x,z,8,8)<14:
            h=mix(self.sea+6,h,fade(clamp((dist(x,z,8,8)-4)/10.)))
        for u,v,y,r,b,_,_ in sites:
            d=dist(x,z,u,v)
            if d<r+b:h=mix(y,h,fade(clamp((d-r)/float(b))))
        y=int(h+.5)
        return y,self.biome(x,z,y)

    def plan(self,cx,cz):
        ox,oz=cx*16,cz*16
        sites=self.sites(ox,oz)
        cols={}
        extra={}
        for x in range(ox,ox+16):
            for z in range(oz,oz+16):
                h,b=self.column(x,z,sites)
                cols[x,z]=(h,b)
                steep=b.get('cliff') and abs(self.raw(x+1,z)-self.raw(x-1,z))+abs(self.raw(x,z+1)-self.raw(x,z-1))>5
                surface=b['cliff'] if steep else b.get('beach',b['surface']) if abs(h-self.sea)<=2 else b['surface']
                for y in range(h-2,max(h,self.sea)+1):
                    extra[x,y,z]=self.t['liquid'] if y>h else surface if y==h or steep else b['soil']
                if h<self.sea and b.get('ice'):extra[x,self.sea,z]=b['ice']
            yield None
        for fi,f in enumerate(self.w['features']):
            above=f['kind']=='scatter'
            for a in range(f['attempts']):
                rand=lambda j:self.rand(cx,cz,10000+fi*100000+a*512+j)
                x,z,y=ox+rand(0)%16,oz+rand(1)%16,f['minY']+rand(2)%(f['maxY']-f['minY']+1)
                for step in range(f['size']):
                    if (x,z) not in cols:break
                    h,b=cols[x,z]
                    ok=(max(f['minY'],self.sea)<=h<=f['maxY'] and (not self.w.get('portal') or dist(x,z,8,8)>5) and not any(dist(x,z,p[0],p[1])<=p[3] for p in sites)) if above else f['minY']<=y<=min(h-4,f['maxY'])
                    if ok and (not f['biomes'] or b['id'] in f['biomes']):extra[x,h+1 if above else y,z]=f['block']
                    dx,dy,dz=[(1,0,0),(-1,0,0),(0,0,1),(0,0,-1),(0,1,0),(0,-1,0)][rand(step+3)%(4 if above else 6)]
                    x,y,z=x+dx,y+dy,z+dz
        if cx==0 and cz==0 and self.w.get('portal'):
            y=self.sea+6
            for x in range(6,12):
                for z in range(6,11):extra[x,y,z]=self.t['rock']
            for x in range(7,11):
                for j in range(5):
                    if x in (7,10) or j in (0,4):extra[x,y+j,8]=self.w['portal']['frame']
        # Batch palettes within a chunk, keep caves empty rather than removing already placed rock.
        for x in range(ox,ox+16):
            groups={}
            for z in range(oz,oz+16):
                h=cols[x,z][0]
                layers={}
                for y in range(max(h,self.sea)+2):
                    if 4<=y<=min(h-4,self.sea-6) and self.t['caves']:
                        k=y//12
                        for j in (k,k+1):
                            if j not in layers:layers[j]=self.noise(x,z,35,200+j)
                        if abs(mix(layers[k],layers[k+1],fade(y/12.-k)))<self.t['caves']:continue
                    b=extra.get((x,y,z),self.t['rock'] if y<h-2 else None)
                    if b:groups.setdefault(b,[]).append((x,y,z))
            for block,points in sorted(groups.items()):yield (block,points)
        trees=[]
        for i,g in enumerate(self.w['groves']):
            density=clamp(.65+self.noise(ox+8,oz+8,74,300+i))
            for a in range(g['attempts']):
                rng=lambda j:self.rand(cx,cz,-1000000-i*256-a*8-j)
                if rng(0)/4294967296.>=density*g['chance']:continue
                v=g['variants'][rng(1)%len(g['variants'])]
                r=v['r']
                x,z=ox+r+rng(2)%(16-2*r),oz+r+rng(3)%(16-2*r)
                h,b=cols[x,z]
                if h<=self.sea or g['biomes'] and b['id'] not in g['biomes']:continue
                if self.w.get('portal') and dist(x,z,8,8)<=r+5:continue
                if any(dist(x,z,p[0],p[1])<=r+p[3] for p in sites+trees):continue
                if any(abs(cols[x+u,z+j][0]-h)>g['maxSlope'] for u in range(-r,r+1) for j in range(-r,r+1)):continue
                trees.append((x,z,h,r))
                yield (None,((x-r,h+1,z-r),NS+':'+self.w['id']+'/'+v['name']+'_r%d_32_32'%(rng(4)%4)))
        for x,z,h,r,b,name,turn in sites:
            part=name+'_r%d_%d_%d'%(turn,cx-x//16+32,cz-z//16+32)
            if part in self.w['pieces']:yield (None,((ox,h+1,oz),NS+':'+self.w['id']+'/'+part))

class Worldgen(object):
    def __init__(self):
        self.f=api.GetEngineCompFactory()
        self.level=api.GetLevelId()
        self.chunks=self.f.CreateChunkSource(self.level)
        self.blocks=self.f.CreateBlock(self.level)
        self.info=self.f.CreateBlockInfo(self.level)
        self.store=self.f.CreateExtraData(self.level)
        self.game=self.f.CreateGame(self.level)
        self.realms={}
        self.work={}
        self.pending={}
        self.cool={}
        self.returns={}
        self.tick=0

    def write(self,d,op):
        if not op:return
        block,data=op
        if not block:
            if not self.game.PlaceStructure(None,data[0],data[1],d,0):raise ValueError(data[1])
            return
        palette=self.blocks.GetBlockPaletteFromPosList(d,data)
        if not palette:raise ValueError('palette')
        count=palette.ReplaceBlockInBlockPalette('minecraft:air',0,block,0)
        if count and not self.blocks.SetBlockByBlockPalette(palette,d,tuple(min(a) for a in zip(*data)),0,0):raise ValueError(block)

    def at(self,d,x,y,z):
        return (self.info.GetBlockNew((x,y,z),d) or {}).get('name')

    def gate(self,d,feet,g):
        x,y,z=feet
        if self.at(d,x,y-1,z)!=g['frame']:return False
        for axis in (0,1):
            for offset in (1,2):
                if all(self.at(d,x+axis*(i-offset),y-1+j,z+(1-axis)*(i-offset))==
                    (g['frame'] if i in (0,3) or j in (0,4) else 'minecraft:air')
                    for i in range(4) for j in range(5)):return True
        return False

    def travel(self,p,r,d,feet):
        link=NS+'_'+r.w['id']+'_gate'
        store=self.f.CreateExtraData(p)
        back=d==r.dim
        at=store.GetExtraData(link) if back else (8,r.sea+7,7)
        if not at:return
        x,y,z=at
        dest=0 if back else r.dim
        ticket=[False,self.tick+600,r,d,tuple(at),feet,link]
        self.pending[p]=ticket
        def loaded(data):
            ticket[0]=data.get('code')==1
        self.chunks.DoTaskOnChunkAsync(dest,(x-3,y-1,z-3),(x+3,y+4,z+3),loaded)

    def update(self):
        self.tick+=1
        if self.tick==1:
            for w in REALMS:
                self.f.CreateDimension(self.level).CreateDimension(w['number'])
                self.realms[w['number']]=Terrain(w,self.game.GetSeed())
        if self.tick%4==1:
            wanted={}
            for p in api.GetPlayerList():
                d=self.f.CreateDimension(p).GetEntityDimensionId()
                pos=self.f.CreatePos(p).GetFootPos()
                if not pos:continue
                feet=tuple(int(math.floor(v)) for v in pos)
                if d in self.realms:
                    radius=self.realms[d].t['radius']
                    for dx in range(-radius,radius+1):
                        for dz in range(-radius,radius+1):
                            k=(d,feet[0]//16+dx,feet[2]//16+dz)
                            wanted[k]=min(wanted.get(k,9999),dx*dx+dz*dz)
                if d==0 and self.returns.get(p)==feet:continue
                self.returns.pop(p,None)
                if p in self.pending:
                    ready,end,r,src,at,origin,link=self.pending[p]
                    g=r.w['portal']
                    if self.tick>end or src!=d or feet!=origin:del self.pending[p]
                    elif ready:
                        dest=0 if d==r.dim else r.dim
                        if dest and not self.store.GetExtraData(NS+'_%d_0_0'%dest):
                            wanted[dest,0,0]=-1
                            continue
                        x,y,z=at
                        if self.gate(d,origin,g) and (dest or self.gate(0,at,g)) and self.at(dest,x,y-1,z) in (g['frame'],r.t['rock']) and self.at(dest,x,y,z)==self.at(dest,x,y+1,z)=='minecraft:air':
                            if dest:self.f.CreateExtraData(p).SetExtraData(link,list(feet))
                            if self.f.CreateDimension(p).ChangePlayerDimension(dest,(x+.5,y,z+.5)) and not dest:self.returns[p]=at
                        self.cool[p]=self.tick+g['cooldown']
                        del self.pending[p]
                elif self.cool.get(p,0)<=self.tick:
                    item=self.f.CreateItem(p).GetPlayerItem(api.GetMinecraftEnum().ItemPosType.CARRIED,0,True) or {}
                    for r in self.realms.values():
                        gate=r.w.get('portal')
                        if gate and d in (0,r.dim) and gate['key']==item.get('newItemName',item.get('itemName')) and self.gate(d,feet,gate):
                            self.travel(p,r,d,feet)
                            break
            self.work=dict((k,self.work.get(k,[None,0])) for k in wanted if not self.store.GetExtraData(NS+'_%d_%d_%d'%k))
            self.order=sorted(self.work,key=lambda k:wanted[k])
        budget={}
        for k in self.order:
            if k not in self.work:continue
            d,x,z=k
            if not budget.setdefault(d,self.realms[d].t['writesPerTick']):continue
            if not self.chunks.CheckChunkState(d,(x*16+8,1,z*16+8)):continue
            task=self.work[k]
            tag=NS+'_%d_%d_%d'%k
            if not task[0]:
                task[0]=self.realms[d].plan(x,z)
                task[1]=self.store.GetExtraData(tag+'_cursor') or 0
                for _ in range(task[1]):next(task[0])
            try:
                while budget[d]>0:
                    op=next(task[0])
                    budget[d]-=1
                    self.write(d,op)
                    task[1]+=1
                self.store.SetExtraData(tag+'_cursor',task[1])
            except StopIteration:
                self.store.SetExtraData(tag,1)
                del self.work[k]
            except Exception:
                self.store.SetExtraData(tag+'_cursor',task[1])
                del self.work[k]
                raise
