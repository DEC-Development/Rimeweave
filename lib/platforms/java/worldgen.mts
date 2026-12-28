import { javaGrowth } from "./worldgen/growth.mts";
import type { WorldDefinition } from "../../../sdk/worldgen.mts";
import { assetChunks, foundation, footprint, landformSegments, piece, rotate } from "../../../sdk/worldgen/terrain.mts";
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
    segments: landformSegments(w.terrain.regions),
    shaped: w.terrain.regions?.centers.some(c => c.landform !== undefined) ?? false,
    growth: w.groves.some(g => g.form),
    habitats: w.groves.some(g => g.habitat) || w.features.some(f => f.habitat) || w.structures.some(s => s.habitat),
    groves: w.groves.map((g) => ({
      ...g,
      variants: g.variants.map((v) => ({
        r: footprint(v),
        height: 1 + Math.max(...v.boxes.map(b => b.to[1])),
        stem: v.boxes.map(b => b.block).find(id => typeof id === "string" && (id.endsWith("_log") || id.endsWith("_stem"))),
        leaves: [...new Set(v.boxes.map(b => b.block).filter(id => typeof id === "string" && (id.endsWith("_leaves") || id.endsWith("_wart_block"))))],
        boxes: [0, 1, 2, 3].map((n) => v.boxes.map((b) => rotate(b, n))),
      })),
    })),
    decorated: w.structures.some((s) => !!s.residents?.length || s.variants.some((t) => t.external || t.assets?.length)),
    structures: w.structures.map((s) => ({
      ...s,
      center: w.terrain.regions?.centers.find(pt => pt.biome === s.region),
      r: Math.max(...s.variants.map(footprint)),
      variants: s.variants.map((t) => {
        if (t.external || t.assets?.length) {
          // The unrotated NBT slices already contain the boxes. Keep only their index and foundation here.
          return [{
            boxes: [],
            provider: t.external?.provider,
            outline: foundation(t, 0, s.depth ?? 0),
            residents: s.residents,
            pieces: Object.fromEntries(assetChunks(t).map(([dx, dz]) => [`${dx},${dz}`, piece(t.name, 0, dx, dz)])),
          }];
        }
        return [0, 1, 2, 3].map((turns) => ({
          boxes: t.boxes.map((b) => rotate(b, turns)),
          residents: s.residents?.map(({ typeId, at }) => ({ typeId, at: rotate({ block: "minecraft:air", from: at, to: at }, turns).from })),
          outline: w.terrain.regions && foundation(t, turns, s.depth ?? 0),
        }));
      }),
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
import net.minecraft.util.RandomSource;
import net.minecraft.world.level.*;
import net.minecraft.world.level.biome.*;
import net.minecraft.world.level.block.*;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.chunk.*;
import net.minecraft.world.level.levelgen.*;
import net.minecraft.world.level.levelgen.blending.Blender;
import net.minecraft.world.level.levelgen.structure.BoundingBox;
import net.minecraft.world.level.levelgen.structure.templatesystem.LiquidSettings;
import net.minecraft.world.level.levelgen.structure.templatesystem.StructurePlaceSettings;
import net.minecraft.world.level.levelgen.structure.templatesystem.StructureTemplateManager;
import java.util.*;
import java.util.concurrent.CompletableFuture;

public final class ContentTerrain extends ChunkGenerator {
 static final String NS="${id}";
 record Center(String biome,int x,int z,double uplift,String landform){}
 record Regions(int size,int searchRadius,Center[] centers){}
 record Region(String biome,String adjacent,double gap,double uplift,double windward){}
 record Terrain(int sea,int undergroundDepth,double scale,double warp,double relief,double caves,double caverns,String floor,String rock,String liquid,String seed,Regions regions){}
 record Climate(String id,double temperature,double moisture,double elevation,String surface,String soil,String ice,String beach,String cliff,String[] patches){}
 record Box(String block,int[] from,int[] to){}
 record Resident(String typeId,int[] at){}
 record Variant(Box[] boxes,int[] outline,Map<String,String> pieces,String provider,Resident[] residents){}
 record Layer(String habitat,boolean startingSite,Center center,Integer maxSurfaceY,int depth,int waterDepth,int spacing,int r,int blend,double chance,int maxSlope,List<String> biomes,Variant[][] variants){}
 record Gate(String frame,String key,int cooldown,String surface){}
 record Feature(String kind,String habitat,String block,int attempts,int minY,int maxY,int size,List<String> biomes){}
 record Tree(int r,int height,String stem,String[] leaves,Box[][] boxes){}
 record Grove(String form,String habitat,int attempts,int maxSlope,double chance,List<String> biomes,Tree[] variants){}
 record Segment(double x0,double z0,double dx,double dz,double length2,double left,double right,double top,double bottom,double radius,double width,boolean river,double start,double end){}
 record Realm(String id,Terrain terrain,Segment[] segments,boolean shaped,Climate[] biomes,boolean decorated,Layer[] structures,boolean growth,boolean habitats,Grove[] groves,Feature[] features,Gate portal){}
 record Site(int x,int z,int h,int depth,int r,int blend,Variant variant){
    double margin(int wx,int wz){
      int a=wx-x,b=wz-z;int[] o=variant.outline;
      if(o==null)return Math.max(Math.abs(a),Math.abs(b))-r;
      int diagonal=Math.max(Math.max(-a-b-o[4],a+b-o[5]),Math.max(a-b-o[6],b-a-o[7]));
      return Math.max(Math.max(Math.max(-a-o[0],a-o[1]),Math.max(-b-o[2],b-o[3])),diagonal*Math.sqrt(.5));
    }
 }
 record Column(int h,Climate b,int caveTop,boolean entrance,String exposed,int floorY,int sealFrom,String habitat){}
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
 @Override
 public void applyBiomeDecoration(WorldGenLevel l,ChunkAccess c,StructureManager m){
   if(!w.decorated)return;
   ChunkPos chunk=c.getPos();
   int ox=chunk.getMinBlockX(),oz=chunk.getMinBlockZ();
   Sampler s=new Sampler(l.getLevel().getChunkSource().randomState());
   List<Site> sites=s.sites(ox,oz);
   for(Site p:sites){
     if(p.variant.pieces==null)continue;
     int dx=chunk.x-(p.x>>4),dz=chunk.z-(p.z>>4);
     String part=p.variant.pieces.get(dx+","+dz);
     if(part==null)continue;
     var ns=p.variant.provider==null?NS:ResourceLocation.parse(p.variant.provider).getNamespace();
     var key=ResourceLocation.fromNamespaceAndPath(ns,w.id+"/"+part);
     var template=l.getLevel().getStructureManager().get(key)
         .orElseThrow(()->new IllegalStateException("Missing landmark template: "+key));
     BlockPos at=new BlockPos(ox,p.h+1-p.depth,oz);
     var random=RandomSource.create(s.hash(chunk.x,chunk.z,part.hashCode()));
     // The slicer omits free entities. Keep the item frames converted from Bedrock blocks.
     var settings=new StructurePlaceSettings().setRandom(random).setIgnoreEntities(false)
         .setBoundingBox(new BoundingBox(ox,c.getMinBuildHeight(),oz,ox+15,c.getMaxBuildHeight()-1,oz+15))
         .setKnownShape(true).setLiquidSettings(LiquidSettings.IGNORE_WATERLOGGING);
     template.placeInWorld(l,at,at,settings,random,Block.UPDATE_CLIENTS|Block.UPDATE_KNOWN_SHAPE);
   }
   // Place each resident once, when its own chunk has finished decoration.
   for(Site p:sites){
     if(p.variant.residents==null)continue;
     for(Resident resident:p.variant.residents){
       int[] a=resident.at;
       BlockPos pos=new BlockPos(p.x+a[0],p.h+1-p.depth+a[1],p.z+a[2]);
       if((pos.getX()>>4)!=chunk.x||(pos.getZ()>>4)!=chunk.z)continue;
       if(!l.getBlockState(pos.below()).isFaceSturdy(l,pos.below(),Direction.UP)||!l.isEmptyBlock(pos)||!l.isEmptyBlock(pos.above()))continue;
       var type=net.minecraft.world.entity.EntityType.byString(resident.typeId).orElseThrow();
       var entity=type.create(l.getLevel());
       if(entity==null)continue;
       entity.moveTo(pos.getX()+.5,pos.getY(),pos.getZ()+.5);
       if(entity instanceof net.minecraft.world.entity.Mob mob)mob.setPersistenceRequired();
       l.addFreshEntity(entity);
     }
   }
 }
 public void createStructures(RegistryAccess a,ChunkGeneratorStructureState s,StructureManager m,ChunkAccess c,StructureTemplateManager p){}
 public void addDebugScreenInfo(List<String> lines,RandomState r,BlockPos pos){lines.add(NS+":"+w.id);}
 static BlockState state(String id){
    if(id.equals("minecraft:snow_layer"))return Blocks.SNOW.defaultBlockState();
    if(id.equals("minecraft:snow"))return Blocks.SNOW_BLOCK.defaultBlockState();
    var state=BuiltInRegistries.BLOCK.getOptional(ResourceLocation.parse(id)).orElseThrow(()->new IllegalArgumentException(id)).defaultBlockState();
    return state.hasProperty(LeavesBlock.PERSISTENT)?state.setValue(LeavesBlock.PERSISTENT,true):state;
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
    // Match sampleRegion in sdk/worldgen/terrain.mts, including negative cells.
    Region region(double x,double z,boolean climate){
      double bend=t.regions.size/48.;
      double u=x+bend*Math.sin(z/213+x/488)+23*Math.sin(z/43)+6*Math.sin((x+z)/13);
      double v=z+bend*Math.sin(x/177-z/455)+19*Math.sin(x/37)+7*Math.sin((z-x)/15);
      double across=0,south=0,strength=0,size=t.regions.size;
      if(climate){
        double a=x-size*Math.round(x/size),b=z-size*Math.round(z/size);
        for(Segment s:w.segments){
          if(s.river||Math.max(s.start,s.end)<=24||a<s.left||a>s.right||b<s.top||b>s.bottom)continue;
          double f=clamp(((a-s.x0)*s.dx+(b-s.z0)*s.dz)/s.length2);
          double dx=a-s.x0-f*s.dx,dz=b-s.z0-f*s.dz,dist=Math.sqrt(dx*dx+dz*dz),d=dist/mix(s.radius,s.width,f);
          if(d>=1)continue;
          double weight=clamp((mix(s.start,s.end,f)-24)/64)*(1-d*d)*(1-d*d),push=255*weight/(dist+40);
          across+=dx*push;south+=dz*push;strength+=weight;
        }
      }
      across/=Math.max(1,strength);south/=Math.max(1,strength);
      double best=Double.POSITIVE_INFINITY,second=best,total=0,height=0;
      Center first=t.regions.centers[0],next=first;
      for(Center c:t.regions.centers){
        double dx=u-c.x,dz=v-c.z;
        dx-=t.regions.size*Math.round(dx/t.regions.size);
        dz-=t.regions.size*Math.round(dz/t.regions.size);
        double sq=dx*dx+dz*dz,scale=t.regions.size/9.,f=1+sq/(scale*scale),weight=1/(f*f*f);
        total+=weight;height+=weight*c.uplift;
        if(strength>0){
          dx+=across;dz+=south;dx-=size*Math.round(dx/size);dz-=size*Math.round(dz/size);sq=dx*dx+dz*dz;
        }
        if(sq<best){second=best;next=first;best=sq;first=c;}
        else if(sq<second){second=sq;next=c;}
      }
      return new Region(first.biome,next.biome,Math.sqrt(second)-Math.sqrt(best),height/total,south/180);
    }
    double caldera(double u,double v){
      double span=318*t.scale,x=u/span,z=v/span,top=0;
      for(int i=(int)Math.floor(x)-1;i<=Math.floor(x)+1;i++)for(int j=(int)Math.floor(z)-1;j<=Math.floor(z)+1;j++){
        long n=hash(i,j,32);
        double dx=x-i-.1-(n&1023)/1280.,dz=z-j-.1-((n>>>10)&1023)/1280.,strength=(n>>>20)/4096.;
        double d=(dx*dx+dz*dz)/.36;
        if(d>=1)continue;
        double r=Math.sqrt(d),profile=(1-d)*(1-d)*(.36+.64*fade(clamp(r*2.6)));
        top=Math.max(top,profile*(32+36*strength));
      }
      return top;
    }
    double regionalRelief(double x,double z,double u,double v,double rise){
      double size=t.regions.size,mass=noise(u,v,166,29)+.16*noise(u,v,73,30),spine=1/(1+2*Math.pow(noise(u,v,147,31),2));
      double roll=noise(x,z,36,34),grain=noise(x,z,15,35);
      double sum=0,total=0;
      for(Center c:t.regions.centers){
        double dx=u-c.x,dz=v-c.z;
        dx-=size*Math.round(dx/size);dz-=size*Math.round(dz/size);
        double d=(dx*dx+dz*dz)/((size*.31)*(size*.31));
        if(d>=1)continue;
        double weight=Math.pow(1-d,6),height=rise+1.8*roll;
        if(c.landform!=null)switch(c.landform){
          case "alpine" -> height=rise*(1.02+.12*spine)+9*mass+(5+4*clamp(rise/80))*roll+1.4*grain;
          case "mesa" -> {
            double bench=rise+mass*14;
            height=.59*rise+13*fade(clamp(bench/33))+16*fade(clamp((bench-38)/33))+9*(fade(clamp(.5+.8*roll))-.5)+.8*grain;
          }
          case "karst" -> {
            double shelf=noise(u,v,155,33)+.23*mass;
            height=.72*rise+(32+9*spine)*fade(clamp((shelf+.12)/1.12))+6*roll+1.35*grain;
          }
          case "caldera" -> height=rise*.71+caldera(mix(x,u,.45),mix(z,v,.45))+8*roll+2.3*grain;
          case "dunes" -> {
            double wind=(.83*u+.47*v)/(27*t.scale)+1.6*mass;
            height=rise*.45+(8+4*spine)*Math.pow(Math.cos(wind),2)+9*mass+2.8*Math.cos((.83*x+.47*z)/8+2*mass+roll);
          }
          case "terraces" -> height=.74*rise+9*fade(clamp((mass+.45)/.64))+11*fade(clamp((mass-.22)/.69))+5*(fade(clamp(.5+roll))-.5)+.8*grain;
          case "crags" -> height=.86*rise+21*spine*spine+12*mass+12*roll+2.7*grain;
          case "basin" -> height=.63*rise+24*fade(clamp((rise+14*mass-9)/63))+2.5*roll+.55*grain;
        }
        sum+=weight*(height-rise);total+=weight;
      }
      return rise+sum/Math.max(.002,total);
    }
    // Same segment list and cross sections as createGenerator in sdk/worldgen/terrain.mts.
    double relief(double x,double z,double uplift){
      double u=x+t.warp*(2*noise(x,z,253,14)+.25*noise(x,z,96,18));
      double v=z+t.warp*(2*noise(x,z,253,15)+.25*noise(x,z,96,19));
      double size=t.regions.size,a=u-size*Math.round(u/size),b=v-size*Math.round(v/size),rise=0,bank=1;
      for(Segment s:w.segments){
        if(a<s.left||a>s.right||b<s.top||b>s.bottom)continue;
        double dx=a-s.x0,dz=b-s.z0,f=clamp((dx*s.dx+dz*s.dz)/s.length2);
        dx-=f*s.dx;dz-=f*s.dz;
        double d=Math.sqrt(dx*dx+dz*dz)/mix(s.radius,s.width,f);
        if(d>=1)continue;
        if(s.river)bank=Math.min(bank,d);
        else rise=Math.max(rise,mix(s.start,s.end,f)*(1-d*d)*(1-d*d));
      }
      double detail=.55*noise(x,z,16,6);
      double hills=11*noise(u,v,363,1)+5*noise(u,v,113,2)+2*noise(u,v,47,5)+detail;
      if(rise>0)rise*=.96+.08*noise(u,v,184,22);
      if(w.shaped)rise=regionalRelief(x,z,u,v,rise);
      double h=t.sea+8+uplift+t.relief*(hills+rise);
      if(bank<1){
        double bed=t.sea-4+9*fade(clamp(bank/.3))+1.6*noise(u,v,88,4)+detail;
        double slope=clamp((bank-.12)/.88);
        h=mix(Math.min(h,bed),h,slope*slope*(3-2*slope));
      }
      if(w.shaped)return h>220?220+32*(h-220)/(h-188):Math.max(6,h);
      return h>158?158+22*(h-158)/(h-136):Math.max(6,h);
    }
    double raw(double x,double z){
      double uplift=t.regions==null?0:region(x,z,false).uplift;
      if(w.shaped||w.segments.length!=0)return relief(x,z,uplift);
      if(t.warp!=0){double u=x;x+=noise(x,z,86,14)*t.warp;z+=noise(u,z,86,15)*t.warp;}
      double ridge=1-Math.abs(noise(x,z,102,3)),river=1-fade(clamp(Math.abs(noise(x,z,160,4))/(t.regions==null?.075:.16)));
      double h=t.sea+8+uplift+t.relief*(noise(x,z,205,1)*26+ridge*ridge*ridge*clamp(.46-noise(x,z,125,2))*32+noise(x,z,36,5)*5+noise(x,z,12,6)*1.7);
      double bed=t.regions==null?t.sea-3:Math.max(t.sea-3,h-15);
      return Math.max(6,Math.min(180,mix(h,Math.min(bed,h),river)));
    }
    Climate biome(int x,int z,int y){return biome(x,z,y,t.regions==null?null:region(x,z,true));}
    Climate biome(int x,int z,int y,Region reg){
      if(reg!=null){
        Climate here=null,there=null;
        for(Climate c:w.biomes){
          if(c.id.equals(reg.biome))here=c;
          if(c.id.equals(reg.adjacent))there=c;
        }
        if(!w.shaped&&w.segments.length==0)return reg.gap<noise(x,z,7,16)*13?there:here;
        if(reg.gap>=300)return here;
        double elevation=(y-t.sea-8)/32.;
        double bias=Math.abs(elevation-here.elevation)-Math.abs(elevation-there.elevation);
        double patch=102*noise(x,z,44,16)+54*noise(x,z,11,25)+21*noise(x,z,3,26);
        double offset=55*Math.max(-2,Math.min(2,bias))+(here.id.compareTo(there.id)<0?patch:-patch);
        return reg.gap<offset?there:here;
      }
      double e=(y-t.sea-8)/32.,a=noise(x,z,147,11)-e*.48,b=noise(x,z,123,12),best=Double.POSITIVE_INFINITY;
      Climate winner=null;
      for(var v:w.biomes){
        double d=Math.pow(v.temperature-a,2)+Math.pow(v.moisture-b,2)+Math.pow(v.elevation-e,2);
        if(d<best){winner=v;best=d;}
      }
      return winner;
    }
    int cell(Layer s,int v,boolean x){
      return Math.floorDiv(v+(s.center==null?0:s.spacing/2-(x?s.center.x:s.center.z)),s.spacing);
    }
    double slope(int x,int z,int r){
      double min=999,max=-1;
      for(int a=-1;a<=1;a++)for(int b=-1;b<=1;b++){double v=raw(x+a*r,z+b*r);min=Math.min(min,v);max=Math.max(max,v);}
      return max-min;
    }
    // Regional searches cover many samples. Reject distant cells before scoring any of them.
    boolean distant(Layer s,int rx,int rz,int x,int z,int d){
      return s.center!=null&&dist(x,z,rx*s.spacing+s.center.x,rz*s.spacing+s.center.z)>d+t.regions.searchRadius;
    }
    Site candidate(int i,int rx,int rz){
      Layer s=w.structures[i];
      int n=s.spacing/16,e=(s.r+s.blend+16)/16,k=100+i*8;
      Variant[] rotations=s.variants[(int)(hash(rx,rz,k+3)%s.variants.length)];
      Variant v=rotations[(int)(hash(rx,rz,k+4)%rotations.length)];
      if(v.provider!=null&&!BuiltInRegistries.BLOCK.containsKey(ResourceLocation.parse(v.provider)))return null;
      if(s.center!=null){
        int span=t.regions.searchRadius/16;
        double best=Double.POSITIVE_INFINITY;Site result=null;
        for(int a=0;a<(span==0?1:13);a++){
          int x=rx*s.spacing+s.center.x+(a==0?0:((int)(hash(rx,rz,k+10000+a*2)%(2*span+1))-span)*16);
          int z=rz*s.spacing+s.center.z+(a==0?0:((int)(hash(rx,rz,k+10001+a*2)%(2*span+1))-span)*16);
          int h=(int)Math.round(raw(x,z));
          if(a!=0&&!biome(x,z,h).id.equals(s.center.biome))continue;
          int surface=s.waterDepth>0?t.sea-s.waterDepth:Math.max(t.sea+4,h);
          surface=Math.min(surface,s.maxSurfaceY==null?180:s.maxSurfaceY);
          double score=slope(x,z,s.r)+2*Math.abs(surface-h);
          if(score<best){
            result=new Site(x,z,surface,s.depth,s.r,s.blend,v);best=score;
          }
        }
        return result;
      }
      if(s.startingSite&&rx==0&&rz==0){
        int c=(e+1)*16+8;
        return new Site(c,c,Math.min(180,Math.max(t.sea+4,(int)Math.round(raw(c,c)))),s.depth,s.r,s.blend,s.variants[0][0]);
      }
      if(hash(rx,rz,k+2)/4294967296.>=s.chance)return null;
      Site result=null;double best=Double.POSITIVE_INFINITY;
      for(int a=0;a<(t.regions==null?1:3);a++){
        int salt=k+(a==0?0:(a+1)*10000);
        int x=(rx*n+e+(int)(hash(rx,rz,salt)%(n-2*e)))*16+8,z=(rz*n+e+(int)(hash(rx,rz,salt+1)%(n-2*e)))*16+8;
        if(dist(x,z,8,8)<=s.r+s.blend+14)continue;
        int h=(int)Math.round(raw(x,z));
        if(s.waterDepth>0?h>=t.sea:h<=t.sea||h>180)continue;
        if(!s.biomes.isEmpty()&&!s.biomes.contains(biome(x,z,h).id))continue;
        double grade=slope(x,z,s.r);if(grade>s.maxSlope)continue;
        int target=s.waterDepth>0?t.sea-s.waterDepth:h;
        double score=grade+Math.abs(target-h)+(s.habitat!=null&&!s.habitat.equals(column(x,z,List.of()).habitat)?18:0);
        if(score<best){result=new Site(x,z,target,s.depth,s.r,s.blend,v);best=score;}
        if(s.habitat==null&&s.waterDepth==0)break;
      }
      return result;
    }
    List<Site> sites(int ox,int oz){
      List<Site> out=new ArrayList<>();
      outer:for(int i=0;i<w.structures.length;i++){
        Layer s=w.structures[i];int rx=cell(s,ox+8,true),rz=cell(s,oz+8,false);
        if(distant(s,rx,rz,ox+8,oz+8,s.r+s.blend+8))continue;
        Site p=candidate(i,rx,rz);
        if(p==null||dist(ox+8,oz+8,p.x,p.z)>p.r+p.blend+8)continue;
        for(int j=0;j<i;j++){
          Layer a=w.structures[j];int d=p.r+p.blend+a.r+a.blend;
          for(int u=cell(a,p.x-d,true);u<=cell(a,p.x+d,true);u++)
          for(int v=cell(a,p.z-d,false);v<=cell(a,p.z+d,false);v++){
            if(distant(a,u,v,p.x,p.z,d))continue;
            Site q=candidate(j,u,v);if(q!=null&&dist(p.x,p.z,q.x,q.z)<=d)continue outer;
          }
        }
        out.add(p);
      }
      return out;
    }
    int grade(int x,int z,double h,List<Site> sites){
      if(w.portal!=null){
        double d=t.regions==null?dist(x,z,8,8):Math.hypot(x-8,z-8);
        h=mix(t.sea+6,h,fade(clamp((d-4)/(t.regions==null?10.:28.))));
      }
      for(Site s:sites){
        double d=s.margin(x,z);
        if(d<s.blend){
          double u=clamp(d/s.blend),edge=t.regions==null?u:u+.52*u*(1-u)*noise(x,z,22,17);
          h=mix(s.h,h,fade(clamp(edge)));
        }
      }
      return (int)Math.round(h);
    }
    int floorAt(int x,int z,int y,List<Site> sites){
      if(t.undergroundDepth==0)return 0;
      int floor=y-t.undergroundDepth;
      for(Site p:sites)if(dist(x,z,p.x,p.z)<=p.r)floor=Math.min(floor,p.h-p.depth-4);
      return Math.max(0,floor);
    }
    int bottom(int x,int z,double h,List<Site> sites){return floorAt(x,z,grade(x,z,h,sites),sites);}
    Column column(int x,int z,List<Site> sites){
      Region reg=t.regions==null?null:region(x,z,true);
      double h=!w.shaped&&w.segments.length==0?raw(x,z):relief(x,z,reg.uplift);
      int y=grade(x,z,h,sites),caveTop=Math.min(y-4,t.sea-6);
      int floorY=floorAt(x,z,y,sites),sealFrom=floorY;
      Climate b=biome(x,z,y,reg);
      boolean upland=false,entrance=false;
      double slope=0;
      if(t.caverns>0&&t.caves>0){
        upland=y>=t.sea+5&&(w.portal==null||dist(x,z,8,8)>32);
        for(Site p:sites){
          int distance=dist(x,z,p.x,p.z);
          if(distance>p.r+p.blend)continue;
          upland=false;
          if(distance<=p.r)caveTop=Math.min(caveTop,p.h+1-p.depth-5);
        }
      }
      if(b.cliff!=null||upland||floorY>0||w.habitats){
        double east=raw(x+1,z),west=raw(x-1,z),south=raw(x,z+1),north=raw(x,z-1);
        if(floorY>0)sealFrom=Math.min(floorY,1+Math.min(
          Math.min(bottom(x+1,z,east,sites),bottom(x-1,z,west,sites)),
          Math.min(bottom(x,z+1,south,sites),bottom(x,z-1,north,sites))));
        slope=Math.abs(east-west)+Math.abs(south-north);
        if(upland&&Math.min(Math.min(east,west),Math.min(south,north))>t.sea+1){
          caveTop=y-4;
          entrance=noise(x+31,z-23,19,650)>.52-.24*clamp(slope/4)&&tunnel(x,caveTop,z)&&tunnel(x,caveTop-1,z);
        }
      }
      double shelter=w.habitats?.64*(reg==null?0:reg.windward)+noise(x,z,139,654)+.42*noise(x,z,51,655)+.16*noise(x,z,15,656):0;
      String habitat=!w.habitats?null:y<=t.sea+7+5*shelter?"bank":y>t.sea+78+22*shelter?"ridge":
        slope>.65+.39*shelter?"slope":shelter>.04?"shelter":"open";
      boolean scree=(w.shaped||w.segments.length>0)&&reg.gap<(w.shaped?46:120)&&y>t.sea+2&&slope+noise(x,z,14,27)>.55+reg.gap/55;
      boolean steep=b.cliff!=null&&slope>(w.shaped||w.segments.length>0?1.65:5);
      String exposed=scree&&!(w.shaped&&steep)?t.rock:steep?b.cliff:null;
      if(b.patches!=null&&b.patches.length>0&&exposed==null&&y>t.sea+2&&(w.portal==null||dist(x,z,8,8)>5)&&sites.stream().noneMatch(p->p.margin(x,z)<=0)){
        double patch=.78*shelter+noise(x,z,27,651)+.43*noise(x,z,9,652)+.17*noise(x,z,3,653);
        if(patch>.29)exposed=b.patches[0];
        else if(patch<-.52&&b.patches.length>1)exposed=b.patches[1];
      }
      return new Column(y,b,caveTop,entrance,exposed,floorY,sealFrom,habitat);
    }
    double opening(int x,int z,int k){
      return t.caverns==0?0:t.caverns*fade(clamp((noise(x+17,z-13,61,600+k)-.05)/.64));
    }
    boolean tunnel(int x,int y,int z){
      int k=y/12;double f=fade((y-k*12)/12.);
      return Math.abs(mix(noise(x,z,35,200+k),noise(x,z,35,201+k),f))<t.caves+mix(opening(x,z,k),opening(x,z,k+1),f);
    }
    boolean cave(int x,int y,int z,Column c){
      if(t.caves==0||y<c.floorY+4)return false;
      return y>c.caveTop?c.entrance&&y<=c.h:tunnel(x,y,z);
    }
${javaGrowth}
    BlockState[] blocks(int x,int z,Column c){
      BlockState[] out=new BlockState[Math.max(t.sea,c.h)+1];
      Arrays.fill(out,0,c.sealFrom,Blocks.AIR.defaultBlockState());
      Arrays.fill(out,c.floorY,out.length,state(t.rock));
      if(t.floor!=null)Arrays.fill(out,c.sealFrom,c.floorY+1,state(t.floor));
      if(t.caves>0){
        int first=(c.floorY+4)/12;
        double left=noise(x,z,35,200+first),a=opening(x,z,first);
        for(int start=first*12;start<=c.caveTop;start+=12){
          double right=noise(x,z,35,201+start/12),b=opening(x,z,1+start/12);
          for(int y=Math.max(c.floorY+4,start);y<=Math.min(start+11,c.caveTop);y++){
            double f=fade((y-start)/12.);
            if(Math.abs(mix(left,right,f))<t.caves+mix(a,b,f))out[y]=Blocks.AIR.defaultBlockState();
          }
          left=right;a=b;
        }
      }
      if(c.entrance)Arrays.fill(out,c.caveTop+1,c.h+1,Blocks.AIR.defaultBlockState());
      else{
        out[c.h-1]=out[c.h-2]=state(c.exposed!=null?c.exposed:c.b.soil);
        out[c.h]=state(c.exposed!=null?c.exposed:c.b.beach!=null&&Math.abs(c.h-t.sea)<=2?c.b.beach:c.b.surface);
      }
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
     for(int y=col.sealFrom;y<blocks.length;y++)if(!blocks[y].isAir())chunk.setBlockState(pos.set(x,y,z),blocks[y],false);
   }
   for(int fi=0;fi<w.features.length;fi++){
     Feature f=w.features[fi];boolean above=f.kind.equals("scatter");
     BlockState block=state(f.block);
     for(int a=0;a<f.attempts;a++){
       int salt=10000+fi*100000+a*512,cx=ox>>4,cz=oz>>4;
       int x=(int)(s.hash(cx,cz,salt)%16),z=(int)(s.hash(cx,cz,salt+1)%16),y=f.minY+(int)(s.hash(cx,cz,salt+2)%(f.maxY-f.minY+1));
       for(int step=0;step<f.size;step++){
         Column col=cols[z*16+x];int wx=ox+x,wz=oz+z;
         int h=above?col.h+1:y+col.floorY;
         boolean ok=above?!col.entrance&&(f.habitat==null||f.habitat.equals(col.habitat))&&col.h>=Math.max(t.sea,f.minY)&&col.h<=f.maxY&&(w.portal==null||dist(wx,wz,8,8)>5)&&sites.stream().noneMatch(p->p.margin(wx,wz)<=0):y>=f.minY&&y<=f.maxY&&h<=col.h-4&&(t.undergroundDepth==0||y>=4)&&!s.cave(wx,h,wz,col);
         if(ok&&(f.biomes.isEmpty()||f.biomes.contains(col.b.id)))chunk.setBlockState(pos.set(wx,h,wz),block,false);
         switch((int)(s.hash(cx,cz,salt+step+3)%(above?4:6))){
           case 0->x++;case 1->x--;case 2->z++;case 3->z--;case 4->y++;case 5->y--;
         }
         if(x<0||x>=16||z<0||z>=16)break;
       }
     }
   }
   if(w.growth)for(var entry:s.growth(ox,oz,cols,sites).entrySet()){
     int index=entry.getKey();
     chunk.setBlockState(pos.set(ox+(index&15),index>>8,oz+((index>>4)&15)),state(entry.getValue()),false);
   }
   List<Site> plants=new ArrayList<>();
   for(int i=0;i<w.groves.length;i++){
     Grove g=w.groves[i];if(g.form!=null)continue;double density=clamp(.65+s.noise(ox+8,oz+8,74,300+i));
     attempt:for(int a=0;a<g.attempts;a++){
       int salt=-1000000-i*256-a*8,cx=ox>>4,cz=oz>>4;
       if(s.hash(cx,cz,salt)/4294967296.>=density*g.chance)continue;
       Tree v=g.variants[(int)(s.hash(cx,cz,salt-1)%g.variants.length)];
       int r=v.r,x=r+(int)(s.hash(cx,cz,salt-2)%(16-2*r)),z=r+(int)(s.hash(cx,cz,salt-3)%(16-2*r)),wx=ox+x,wz=oz+z;
       Column col=cols[z*16+x];int h=col.h;
       if(h<=t.sea||!g.biomes.isEmpty()&&!g.biomes.contains(col.b.id)||w.portal!=null&&dist(wx,wz,8,8)<=r+5)continue;
       if(h>190)for(Box box:v.boxes[0])if(h+1+box.to[1]>319)continue attempt;
       for(Site p:sites)if(p.margin(wx,wz)<=r)continue attempt;
       for(Site p:plants)if(p.margin(wx,wz)<=r)continue attempt;
       for(int u=-r;u<=r;u++)for(int b=-r;b<=r;b++){
         Column ground=cols[(z+b)*16+x+u];
         if(ground.entrance||Math.abs(ground.h-h)>g.maxSlope)continue attempt;
       }
       plants.add(new Site(wx,wz,h,0,r,0,new Variant(v.boxes[(int)(s.hash(cx,cz,salt-4)%4)],null,null,null,null)));
     }
   }
   sites.addAll(plants);
   for(Site p:sites)for(Box b:p.variant.boxes){
     BlockState block=state(b.block);
     for(int x=Math.max(ox,p.x+b.from[0]);x<=Math.min(ox+15,p.x+b.to[0]);x++)
     for(int z=Math.max(oz,p.z+b.from[2]);z<=Math.min(oz+15,p.z+b.to[2]);z++)
     for(int y=p.h+1-p.depth+b.from[1];y<=p.h+1-p.depth+b.to[1];y++)chunk.setBlockState(pos.set(x,y,z),block,false);
   }
   if(ox==0&&oz==0&&w.portal!=null){
     int y=t.sea+6;
     for(int x=6;x<=11;x++)for(int z=6;z<=10;z++)chunk.setBlockState(pos.set(x,y,z),state(t.rock),false);
     for(int x=7;x<=10;x++)for(int j=0;j<=4;j++){
       String block=x==7||x==10||j==0||j==4?w.portal.frame:w.portal.surface;
       if(block!=null)chunk.setBlockState(pos.set(x,y+j,8),state(block),false);
     }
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
       if(!(i==0||i==3||j==0||j==4?b.is(frame):g.surface==null?b.isAir():b.is(state(g.surface).getBlock())))ok=false;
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
       Gate g=realm.portal;if(g==null||g.surface==null&&!BuiltInRegistries.ITEM.getKey(player.getMainHandItem().getItem()).toString().equals(g.key))continue;
       var dimension=ResourceKey.create(Registries.DIMENSION,ResourceLocation.fromNamespaceAndPath(NS,realm.id));
       var level=player.serverLevel();boolean back=level.dimension().equals(dimension);
       if(!back&&!level.dimension().equals(Level.OVERWORLD))continue;
       BlockPos feet=player.blockPosition();if(g.surface!=null&&!level.getBlockState(feet).is(state(g.surface).getBlock())||!gate(level,feet,g))continue;
       String prefix=NS+"."+realm.id+"=";
       String link=player.getTags().stream().filter(a->a.startsWith(prefix)).findFirst().orElse(null);
       ServerLevel dest=back?server.overworld():server.getLevel(dimension);
       if(dest==null||back&&link==null)continue;
       BlockPos at=new BlockPos(8,realm.terrain.sea+7,7);
       if(back){try{at=BlockPos.of(Long.parseLong(link.substring(prefix.length())));}catch(NumberFormatException bad){continue;}}
       dest.getChunkAt(at);
       if(!dest.getBlockState(at.below()).isFaceSturdy(dest,at.below(),Direction.UP))continue;
       if(back?!gate(dest,at,g):!dest.getBlockState(at.below()).is(state(realm.terrain.rock).getBlock())||!dest.getBlockState(at).isAir()||!dest.getBlockState(at.above()).isAir())continue;
       if(!back){if(link!=null)player.removeTag(link);if(!player.addTag(prefix+feet.asLong()))continue;}
       player.teleportTo(dest,at.getX()+.5,at.getY(),at.getZ()+.5,player.getYRot(),player.getXRot());
       if(back)returns.put(player,at);cooldowns.put(player,now+g.cooldown);break;
     }
   }
 }
}
`;
}
