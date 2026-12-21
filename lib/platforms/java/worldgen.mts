import type { WorldDefinition } from "../../../sdk/worldgen.mts";
import { footprint, rotate } from "../../../sdk/worldgen/terrain.mts";
import type { Files } from "../../build/artifacts.mts";

export function javaDimensions(id: string, worlds: WorldDefinition[], files: Files) {
  for (const w of worlds) {
    files["data/" + id + "/dimension/" + w.id + ".json"] = JSON.stringify({
      type: "minecraft:overworld",
      generator: {
        type: id + ":terrain",
        realm: w.id,
        biome_source: { type: "minecraft:fixed", biome: w.terrain.defaultBiome },
      },
    });
  }
}
export function javaWorldgen(id: string, worlds: WorldDefinition[], neo: boolean) {
  const definitions = worlds.map((w) => ({
    ...w,
    groves: w.groves.map((g) => ({
      ...g,
      variants: g.variants.map((v) => ({
        r: footprint(v),
        boxes: [0, 1, 2, 3].map((n) => v.boxes.map((b) => rotate(b, n))),
      })),
    })),
    structures: w.structures.map((s) => ({
      ...s,
      r: Math.max(...s.variants.map(footprint)),
      variants: s.variants.map((t) =>
        [0, 1, 2, 3].map((turns) => t.boxes.map((b) => rotate(b, turns))),
      ),
    })),
  }));
  const json = JSON.stringify(definitions);
  const literal = Array.from({ length: Math.ceil(json.length / 10000) }, (_, i) =>
    JSON.stringify(json.slice(i * 10000, (i + 1) * 10000)),
  ).join(",");
  return `package rimeweave.mod_${id};
import com.google.gson.*;
import com.mojang.serialization.*;
import com.mojang.serialization.codecs.RecordCodecBuilder;
import net.minecraft.core.*;
import net.minecraft.core.registries.*;
import net.minecraft.resources.*;
import net.minecraft.server.level.*;
import net.minecraft.world.level.*;
import net.minecraft.world.level.biome.*;
import net.minecraft.world.level.block.*;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.chunk.*;
import net.minecraft.world.level.levelgen.*;
import net.minecraft.world.level.levelgen.blending.Blender;
import net.minecraft.world.level.levelgen.structure.templatesystem.StructureTemplateManager;
import java.util.*;
import java.util.concurrent.CompletableFuture;

public final class ContentTerrain extends ChunkGenerator {
 static final String NS="${id}";
 record Terrain(int sea,double scale,double warp,double relief,double caves,String rock,String liquid,String seed){}
 record Climate(String id,double temperature,double moisture,double elevation,String surface,String soil,String ice,String beach,String cliff){}
 record Box(String block,int[] from,int[] to){}
 record Layer(boolean startingSite,int spacing,int r,int blend,double chance,int maxSlope,List<String> biomes, Box[][][] variants){}
 record Gate(String frame,String key,int cooldown){}
 record Feature(String kind,String block,int attempts,int minY,int maxY,int size,List<String> biomes){}
 record Tree(int r,Box[][] boxes){}
 record Grove(int attempts,int maxSlope,double chance,List<String> biomes,Tree[] variants){}
 record Realm(String id,Terrain terrain,Climate[] biomes,Layer[] structures,Grove[] groves,Feature[] features,Gate portal){}
 record Site(int x,int z,int h,int r,int blend,Box[] boxes){}
 record Column(int h,Climate b){}
 static final Realm[] worlds=new Gson().fromJson(String.join("",${literal}),Realm[].class);
 static final MapCodec<ContentTerrain> CODEC=RecordCodecBuilder.mapCodec(i->i.group(
    BiomeSource.CODEC.fieldOf("biome_source").forGetter(ContentTerrain::getBiomeSource),
    Codec.STRING.fieldOf("realm").forGetter((ContentTerrain g)->g.w.id)
 ).apply(i,ContentTerrain::new));
 final Realm w;
 final Terrain t;
 ContentTerrain(BiomeSource src,String id){
    super(src);w=Arrays.stream(worlds).filter(v->v.id.equals(id)).findFirst().orElseThrow();t=w.terrain;
 }
 static void register(${neo ? "net.neoforged.bus.api.IEventBus bus" : ""}){
 ${
   neo
     ? `
    var types=net.neoforged.neoforge.registries.DeferredRegister.create(Registries.CHUNK_GENERATOR,NS);
    types.register("terrain",()->CODEC);
    types.register(bus);
    net.neoforged.neoforge.common.NeoForge.EVENT_BUS.addListener((net.neoforged.neoforge.event.tick.ServerTickEvent.Post e)->tick(e.getServer()));
 `
     : `
    Registry.register(BuiltInRegistries.CHUNK_GENERATOR,ResourceLocation.fromNamespaceAndPath(NS,"terrain"),CODEC);
    net.fabricmc.fabric.api.event.lifecycle.v1.ServerTickEvents.END_SERVER_TICK.register(ContentTerrain::tick);
 `
 }
 }
 protected MapCodec<? extends ChunkGenerator> codec(){return CODEC;}
 public int getMinY(){return -64;}
 public int getSeaLevel(){return t.sea;}
 public int getGenDepth(){return 384;}
 public void buildSurface(WorldGenRegion l,StructureManager m,RandomState r,ChunkAccess c){}
 public void spawnOriginalMobs(WorldGenRegion l){}
 public void applyCarvers(WorldGenRegion l,long k,RandomState r,BiomeManager b,StructureManager m,ChunkAccess c,GenerationStep.Carving phase){}
 public void applyBiomeDecoration(WorldGenLevel l,ChunkAccess c,StructureManager m){}
 public void createStructures(RegistryAccess a,ChunkGeneratorStructureState s,StructureManager m,ChunkAccess c,StructureTemplateManager p){}
 public void addDebugScreenInfo(List<String> lines,RandomState r,BlockPos pos){lines.add(NS+":"+w.id);}
 static BlockState state(String id){
    if(id.equals("minecraft:spruce_leaves"))return Blocks.SPRUCE_LEAVES.defaultBlockState().setValue(LeavesBlock.PERSISTENT,true);
    if(id.equals("minecraft:snow_layer"))return Blocks.SNOW.defaultBlockState();
    if(id.equals("minecraft:snow"))return Blocks.SNOW_BLOCK.defaultBlockState();
    return BuiltInRegistries.BLOCK.getOptional(ResourceLocation.parse(id)).orElseThrow(()->new IllegalArgumentException(id)).defaultBlockState();
 }
 static double clamp(double v){return Math.max(0,Math.min(1,v));}
 static double fade(double v){return v*v*v*(v*(v*6-15)+10);}
 static double mix(double a,double b,double u){return a+(b-a)*u;}
 static int dist(int x,int z,int a,int b){return Math.max(Math.abs(x-a),Math.abs(z-b));}
 final class Sampler {
    final int key;
    Sampler(RandomState r){
       key=t.seed==null?r.getOrCreateRandomFactory(ResourceLocation.fromNamespaceAndPath(NS,w.id)).at(0,0,0).nextInt():(t.seed+":"+w.id).hashCode();
    }
    long hash(int x,int z,int k){
      int a=key^(x*0x1f1f1f1f)^(z*0x6c8e9cf5)^(k*0x9e3779b9);
      a=(a^(a>>>16))*0x7feb352d;a=(a^(a>>>15))*0x846ca68b;
      return Integer.toUnsignedLong(a^(a>>>16));
    }
    double dot(int i,int j,double u,double v,int k){
      int b=(int)hash(i,j,k)&7;
      double dx=(b&1)!=0?u:-u,dz=(b&2)!=0?v:-v;
      return (b&4)!=0?dx+dz:(b&2)!=0?((b&1)!=0?v:-v):dx;
    }
    double noise(double x,double z,int p,int k){
      x/=p*t.scale;z/=p*t.scale;
      int i=(int)Math.floor(x),j=(int)Math.floor(z);
      double u=x-i,v=z-j;
      return mix(mix(dot(i,j,u,v,k),dot(i+1,j,u-1,v,k),fade(u)),mix(dot(i,j+1,u,v-1,k),dot(i+1,j+1,u-1,v-1,k),fade(u)),fade(v))*1.55;
    }
    double raw(double x,double z){
      if(t.warp!=0){double u=x;x+=noise(x,z,86,14)*t.warp;z+=noise(u,z,86,15)*t.warp;}
      double ridge=1-Math.abs(noise(x,z,102,3)),river=1-fade(clamp(Math.abs(noise(x,z,160,4))/.075));
      double h=t.sea+8+t.relief*(noise(x,z,205,1)*26+ridge*ridge*ridge*clamp(.46-noise(x,z,125,2))*32+noise(x,z,36,5)*5+noise(x,z,12,6)*1.7);
      return Math.max(6,Math.min(180,mix(h,Math.min(t.sea-3,h),river)));
    }
    Climate biome(int x,int z,int y){
      double e=(y-t.sea-8)/32.,a=noise(x,z,147,11)-e*.48,b=noise(x,z,123,12),best=Double.POSITIVE_INFINITY;
      Climate winner=null;
      for(var v:w.biomes){
        double d=Math.pow(v.temperature-a,2)+Math.pow(v.moisture-b,2)+Math.pow(v.elevation-e,2);
        if(d<best){winner=v;best=d;}
      }
      return winner;
    }
    Site candidate(int i,int rx,int rz){
      Layer s=w.structures[i];
      int n=s.spacing/16,e=(s.r+s.blend+16)/16,k=100+i*8;
      if(s.startingSite&&rx==0&&rz==0){
        int c=(e+1)*16+8;
        return new Site(c,c,Math.max(t.sea+4,(int)Math.round(raw(c,c))),s.r,s.blend,s.variants[0][0]);
      }
      int x=(rx*n+e+(int)(hash(rx,rz,k)%(n-2*e)))*16+8,z=(rz*n+e+(int)(hash(rx,rz,k+1)%(n-2*e)))*16+8;
      if(hash(rx,rz,k+2)/4294967296.>=s.chance||dist(x,z,8,8)<=s.r+s.blend+14)return null;
      int h=(int)Math.round(raw(x,z));
      if(h<=t.sea||!s.biomes.isEmpty()&&!s.biomes.contains(biome(x,z,h).id))return null;
      double min=999,max=-1;
      for(int a=-1;a<=1;a++)for(int b=-1;b<=1;b++){double v=raw(x+a*s.r,z+b*s.r);min=Math.min(min,v);max=Math.max(max,v);}
      if(max-min>s.maxSlope)return null;
      return new Site(x,z,h,s.r,s.blend,s.variants[(int)(hash(rx,rz,k+3)%s.variants.length)][(int)(hash(rx,rz,k+4)%4)]);
    }
    List<Site> sites(int ox,int oz){
      List<Site> out=new ArrayList<>();
      outer:for(int i=0;i<w.structures.length;i++){
        Layer s=w.structures[i];Site p=candidate(i,Math.floorDiv(ox,s.spacing),Math.floorDiv(oz,s.spacing));
        if(p==null||dist(ox+8,oz+8,p.x,p.z)>p.r+p.blend+8)continue;
        for(int j=0;j<i;j++){
          Layer a=w.structures[j];int d=p.r+p.blend+a.r+a.blend;
          for(int u=Math.floorDiv(p.x-d,a.spacing);u<=Math.floorDiv(p.x+d,a.spacing);u++)
          for(int v=Math.floorDiv(p.z-d,a.spacing);v<=Math.floorDiv(p.z+d,a.spacing);v++){
            Site q=candidate(j,u,v);if(q!=null&&dist(p.x,p.z,q.x,q.z)<=d)continue outer;
          }
        }
        out.add(p);
      }
      return out;
    }
    Column column(int x,int z,List<Site> sites){
      double h=raw(x,z);int d=dist(x,z,8,8);
      if(w.portal!=null&&d<14)h=mix(t.sea+6,h,fade(clamp((d-4)/10.)));
      for(Site s:sites){
        d=dist(x,z,s.x,s.z);
        if(d<s.r+s.blend)h=mix(s.h,h,fade(clamp((d-s.r)/(double)s.blend)));
      }
      int y=(int)Math.round(h);return new Column(y,biome(x,z,y));
    }
    boolean cave(int x,int y,int z){
      if(t.caves==0||y<4||y>t.sea-6)return false;
      int k=y/12;
      return Math.abs(mix(noise(x,z,35,200+k),noise(x,z,35,201+k),fade(y/12.-k)))<t.caves;
    }
    BlockState[] blocks(int x,int z,Column c){
      BlockState[] out=new BlockState[Math.max(t.sea,c.h)+1];
      Arrays.fill(out,state(t.rock));
      for(int y=4;y<=c.h-4;y++)if(cave(x,y,z))out[y]=Blocks.AIR.defaultBlockState();
      boolean steep=c.b.cliff!=null&&Math.abs(raw(x+1,z)-raw(x-1,z))+Math.abs(raw(x,z+1)-raw(x,z-1))>5;
      out[c.h-1]=out[c.h-2]=state(steep?c.b.cliff:c.b.soil);
      out[c.h]=state(steep?c.b.cliff:c.b.beach!=null&&Math.abs(c.h-t.sea)<=2?c.b.beach:c.b.surface);
      if(c.h<t.sea){Arrays.fill(out,c.h+1,t.sea+1,state(t.liquid));if(c.b.ice!=null)out[t.sea]=state(c.b.ice);}
      return out;
    }
 }
 public NoiseColumn getBaseColumn(int x,int z,LevelHeightAccessor l,RandomState r){
   Sampler s=new Sampler(r);return new NoiseColumn(0,s.blocks(x,z,s.column(x,z,s.sites(x&~15,z&~15))));
 }
 public int getBaseHeight(int x,int z,Heightmap.Types type,LevelHeightAccessor l,RandomState r){
   Sampler s=new Sampler(r);BlockState[] blocks=s.blocks(x,z,s.column(x,z,s.sites(x&~15,z&~15)));
   for(int y=blocks.length-1;y>=0;y--)if(type.isOpaque().test(blocks[y]))return y+1;
   return l.getMinBuildHeight();
 }

 public CompletableFuture<ChunkAccess> fillFromNoise(Blender blender,RandomState random,StructureManager structures,ChunkAccess chunk){
   Sampler s=new Sampler(random);
   int ox=chunk.getPos().getMinBlockX(),oz=chunk.getPos().getMinBlockZ();
   List<Site> sites=s.sites(ox,oz);
   Column[] cols=new Column[256];
   BlockPos.MutableBlockPos pos=new BlockPos.MutableBlockPos();
   for(int i=0;i<256;i++){
     int x=ox+i%16,z=oz+i/16;
     Column col=cols[i]=s.column(x,z,sites);
     BlockState[] blocks=s.blocks(x,z,col);
     for(int y=0;y<blocks.length;y++)if(!blocks[y].isAir())chunk.setBlockState(pos.set(x,y,z),blocks[y],false);
   }
   for(int fi=0;fi<w.features.length;fi++){
     Feature f=w.features[fi];boolean above=f.kind.equals("scatter");
     BlockState block=state(f.block);
     for(int a=0;a<f.attempts;a++){
       int salt=10000+fi*100000+a*512,cx=ox>>4,cz=oz>>4;
       int x=(int)(s.hash(cx,cz,salt)%16),z=(int)(s.hash(cx,cz,salt+1)%16),y=f.minY+(int)(s.hash(cx,cz,salt+2)%(f.maxY-f.minY+1));
       for(int step=0;step<f.size;step++){
         Column col=cols[z*16+x];int wx=ox+x,wz=oz+z;
         boolean ok=above?col.h>=Math.max(t.sea,f.minY)&&col.h<=f.maxY&&(w.portal==null||dist(wx,wz,8,8)>5)&&sites.stream().noneMatch(p->dist(wx,wz,p.x,p.z)<=p.r):y>=f.minY&&y<=f.maxY&&y<=col.h-4&&!s.cave(wx,y,wz);
         if(ok&&(f.biomes.isEmpty()||f.biomes.contains(col.b.id)))chunk.setBlockState(pos.set(wx,above?col.h+1:y,wz),block,false);
         switch((int)(s.hash(cx,cz,salt+step+3)%(above?4:6))){
           case 0->x++;case 1->x--;case 2->z++;case 3->z--;case 4->y++;case 5->y--;
         }
         if(x<0||x>=16||z<0||z>=16)break;
       }
     }
   }
   List<Site> plants=new ArrayList<>();
   for(int i=0;i<w.groves.length;i++){
     Grove g=w.groves[i];double density=clamp(.65+s.noise(ox+8,oz+8,74,300+i));
     attempt:for(int a=0;a<g.attempts;a++){
       int salt=-1000000-i*256-a*8,cx=ox>>4,cz=oz>>4;
       if(s.hash(cx,cz,salt)/4294967296.>=density*g.chance)continue;
       Tree v=g.variants[(int)(s.hash(cx,cz,salt-1)%g.variants.length)];
       int r=v.r,x=r+(int)(s.hash(cx,cz,salt-2)%(16-2*r)),z=r+(int)(s.hash(cx,cz,salt-3)%(16-2*r)),wx=ox+x,wz=oz+z;
       Column col=cols[z*16+x];int h=col.h;
       if(h<=t.sea||!g.biomes.isEmpty()&&!g.biomes.contains(col.b.id)||w.portal!=null&&dist(wx,wz,8,8)<=r+5)continue;
       for(Site p:sites)if(dist(wx,wz,p.x,p.z)<=p.r+r)continue attempt;
       for(Site p:plants)if(dist(wx,wz,p.x,p.z)<=p.r+r)continue attempt;
       for(int u=-r;u<=r;u++)for(int b=-r;b<=r;b++)if(Math.abs(cols[(z+b)*16+x+u].h-h)>g.maxSlope)continue attempt;
       plants.add(new Site(wx,wz,h,r,0,v.boxes[(int)(s.hash(cx,cz,salt-4)%4)]));
     }
   }
   sites.addAll(plants);
   for(Site p:sites)for(Box b:p.boxes){
     BlockState block=state(b.block);
     for(int x=Math.max(ox,p.x+b.from[0]);x<=Math.min(ox+15,p.x+b.to[0]);x++)
     for(int z=Math.max(oz,p.z+b.from[2]);z<=Math.min(oz+15,p.z+b.to[2]);z++)
     for(int y=p.h+1+b.from[1];y<=p.h+1+b.to[1];y++)chunk.setBlockState(pos.set(x,y,z),block,false);
   }
   if(ox==0&&oz==0&&w.portal!=null){
     int y=t.sea+6;
     for(int x=6;x<=11;x++)for(int z=6;z<=10;z++)chunk.setBlockState(pos.set(x,y,z),state(t.rock),false);
     for(int x=7;x<=10;x++)for(int j=0;j<=4;j++)if(x==7||x==10||j==0||j==4)chunk.setBlockState(pos.set(x,y+j,8),state(w.portal.frame),false);
   }
   return CompletableFuture.completedFuture(chunk);
 }
 static boolean gate(ServerLevel level,BlockPos feet,Gate g){
   Block frame=state(g.frame).getBlock();
   if(!level.getBlockState(feet.below()).is(frame))return false;
   for(var dir:new Direction[]{Direction.EAST,Direction.SOUTH})for(int offset=1;offset<=2;offset++){
     BlockPos base=feet.below().relative(dir,-offset);
     boolean ok=true;
     for(int i=0;i<4;i++)for(int j=0;j<5;j++){
       var b=level.getBlockState(base.relative(dir,i).above(j));
       if(!(i==0||i==3||j==0||j==4?b.is(frame):b.isAir()))ok=false;
     }
     if(ok)return true;
   }
   return false;
 }
 static final Map<ServerPlayer,BlockPos> returns=new WeakHashMap<>();
 static final Map<ServerPlayer,Integer> cooldowns=new WeakHashMap<>();
 static void tick(net.minecraft.server.MinecraftServer server){
   int now=server.getTickCount();if(now%4!=0)return;
   for(ServerPlayer player:server.getPlayerList().getPlayers()){
     if(player.blockPosition().equals(returns.get(player))&&player.serverLevel()==server.overworld())continue;
     returns.remove(player);
     if(player.isSpectator()||!player.isAlive()||cooldowns.getOrDefault(player,0)>now)continue;
     for(Realm realm:worlds){
       Gate g=realm.portal;if(g==null||!BuiltInRegistries.ITEM.getKey(player.getMainHandItem().getItem()).toString().equals(g.key))continue;
       var dimension=ResourceKey.create(Registries.DIMENSION,ResourceLocation.fromNamespaceAndPath(NS,realm.id));
       var level=player.serverLevel();boolean back=level.dimension().equals(dimension);
       if(!back&&!level.dimension().equals(Level.OVERWORLD))continue;
       BlockPos feet=player.blockPosition();if(!gate(level,feet,g))continue;
       String prefix=NS+"."+realm.id+"=";
       String link=player.getTags().stream().filter(a->a.startsWith(prefix)).findFirst().orElse(null);
       ServerLevel dest=back?server.overworld():server.getLevel(dimension);
       if(dest==null||back&&link==null)continue;
       BlockPos at=new BlockPos(8,realm.terrain.sea+7,7);
       if(back){try{at=BlockPos.of(Long.parseLong(link.substring(prefix.length())));}catch(NumberFormatException bad){continue;}}
       dest.getChunkAt(at);
       if(!back&&!dest.getBlockState(at.below()).is(state(realm.terrain.rock).getBlock())||!dest.getBlockState(at).isAir()||!dest.getBlockState(at.above()).isAir()||!dest.getBlockState(at.below()).isFaceSturdy(dest,at.below(),Direction.UP)||back&&!gate(dest,at,g))continue;
       if(!back){if(link!=null)player.removeTag(link);if(!player.addTag(prefix+feet.asLong()))continue;}
       player.teleportTo(dest,at.getX()+.5,at.getY(),at.getZ()+.5,player.getYRot(),player.getXRot());
       if(back)returns.put(player,at);cooldowns.put(player,now+g.cooldown);break;
     }
   }
 }
}
`;
}
