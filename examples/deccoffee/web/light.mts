import * as T from "three";
import { fixtures, deckVertex } from "./materials.mts";
import { atmosphere, shafts, sunlight } from "./sky.mts";
import type { ModelGeometry, VoxelBlock } from "@dec-development/rimeweave/simulator";

// The camera pass keeps the exact model edges. Secondary rays traverse an 8³
// occupancy grid per block in the café and a one-cell grid in the distant forest.
export function lighting(
  renderer: T.WebGLRenderer,
  scene: T.Scene,
  camera: T.PerspectiveCamera,
  blocks: VoxelBlock[],
  models: Record<string, ModelGeometry>,
  atlas: T.Texture,
  channels: T.Texture,
  deck: string,
) {
  const width = 32 * 8; // Include the terrace in the fine grid, from x=-10 through 21.
  const near = new Uint8Array(width * 128 * 128),
    far = new Uint8Array(112 * 32 * 104);
  for (const { x, y, z, id } of blocks) {
    const geo = models[id.split(":")[1]];
    for (const c of geo.bones[0].cubes!) {
      if (!("east" in c.uv) || !c.uv.east) throw Error("Expected per-face terrain UV");
      const [u, v] = c.uv.east.uv;
      const code = 1 + (u >> 4) + 8 * (v >> 4);
      if (x < -10 || x >= 22 || y < -2 || y >= 14 || z < -8 || z >= 8) {
        if (x >= -56 && x < 56 && z >= -52 && z < 52 && y >= -2 && y < 30)
          far[x + 56 + 112 * (y + 2 + 32 * (z + 52))] = code;
        break;
      }
      const origin = [x * 8 + 84, y * 8 + 16, z * 8 + 68].map((a, i) => a + c.origin[i] / 2);
      // Mark occupied fine-grid bricks. Rays cross empty bricks in one step.
      far[x + 56 + 112 * (y + 2 + 32 * (z + 52))] = 255;
      const lo = origin.map(Math.floor),
        hi = origin.map((a, i) => Math.ceil(a + c.size[i] / 2));
      for (let k = lo[2]; k < hi[2]; k++)
        for (let j = lo[1]; j < hi[1]; j++)
          near.fill(code, lo[0] + width * (j + 128 * k), hi[0] + width * (j + 128 * k));
    }
  }
  function volume(data: Uint8Array, x: number, y: number, z: number) {
    const t = new T.Data3DTexture(data, x, y, z);
    t.format = T.RedFormat;
    t.minFilter = t.magFilter = T.NearestFilter;
    t.needsUpdate = true;
    return t;
  }
  const gbuffer = new T.WebGLRenderTarget(1, 1, {
    depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType),
  });
  const sample = new T.WebGLRenderTarget(1, 1, {
    depthBuffer: false,
    type: renderer.extensions.has("EXT_color_buffer_float") ? T.HalfFloatType : T.UnsignedByteType,
  });
  const history = sample.clone();
  const material = new T.ShaderMaterial({
    uniforms: { atlas: { value: atlas } },
    vertexShader: `varying vec2 tex;varying vec3 n; varying vec2 deck;
  void main(){
    ${deckVertex}
    tex=uv;n=normal;vec4 p=vec4(position,1.);
    #ifdef USE_INSTANCING
    p=instanceMatrix*p;
    #endif
    gl_Position=projectionMatrix*modelViewMatrix*p;
  }`,
    fragmentShader: `uniform sampler2D atlas;varying vec2 tex;varying vec3 n;
  ${deck}
  void main(){
    vec3 axis=gl_FrontFacing?n:-n;
    float tile=floor(tex.x*8.)+8.*floor((1.-tex.y)*8.);
    // Six axis-aligned faces for each of the 39 tiles fit in one byte.
    float face=dot(abs(axis),vec3(0.,2.,4.))+step(0.,axis.x+axis.y+axis.z);
    gl_FragColor=vec4(texture2D(atlas,tex).rgb*plankLight(tex),(tile*6.+face)/255.);
  }`,
  });
  const pass = new T.Scene(),
    ortho = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const vert = `varying vec2 q;void main(){q=uv;gl_Position=vec4(position.xy,0.,1.);}`;
  const uniforms = {
    channels: { value: channels },
    bulbs: { value: fixtures },
    fine: { value: volume(near, width, 128, 128) },
    coarse: { value: volume(far, 112, 32, 104) },
    albedo: { value: gbuffer.texture },
    depthMap: { value: gbuffer.depthTexture },
    last: { value: history.texture },
    atlas: { value: atlas },
    inv: { value: new T.Matrix4() },
    previous: { value: new T.Matrix4() },
    weight: { value: 1 },
    moving: { value: false },
    eye: { value: camera.position },
    frame: { value: 0 },
    night: { value: false },
    cut: { value: 100 },
    sunDir: { value: sunlight },
  };
  const trace = new T.ShaderMaterial({
    uniforms,
    vertexShader: vert,
    fragmentShader: `
 precision highp sampler3D;
 uniform sampler3D fine,coarse;
 uniform sampler2D albedo,depthMap,last,atlas,channels;
 uniform vec3 bulbs[${fixtures.length}];
 uniform mat4 inv,previous;uniform vec3 eye;uniform float frame,cut,weight;uniform bool night,moving;
 ${atmosphere}
 varying vec2 q;
 float seed;
 float rand(){seed=fract(seed*.1031);seed*=seed+33.33;seed*=seed+seed;return fract(seed);}
 vec3 jitter(){return vec3(rand(),rand(),rand())*2.-1.;}
 vec2 tileUV(int i){return (vec2(i%8,7-i/8)+.5)/8.;}
 vec3 color(int code){
   vec2 uv=tileUV(code-1);
   return texture2D(atlas,uv).rgb+texture2D(channels,uv).r*vec3(3.,1.65,.6);
 }
 // GGX distribution, Schlick Fresnel and Smith visibility with finite-size lights.
 vec3 spec(vec3 n,vec3 v,vec3 l,float rough,vec3 f0){
   vec3 h=normalize(l+v);
   float nv=max(.01,dot(n,v)),nl=max(.01,dot(n,l)),nh=max(0.,dot(n,h));
   float a=rough*rough+.048, a2=a*a, t=nh*nh*(a2-1.)+1.;
   float k=(rough+1.)*(rough+1.)*.125;
   vec3 F=mix(f0,vec3(1.),pow(1.-clamp(dot(v,h),0.,1.),5.));
   return F*a2/(4.*t*t*mix(nv,1.,k)*mix(nl,1.,k));
 }
 vec3 hitNormal;
 int ray(vec3 p,vec3 dir,float limit,out float dist){
   dir+=vec3(.000001);
   vec3 s=sign(dir),l=1./abs(dir),edge=step(vec3(0.),dir);
   dist=.015;
   hitNormal=-dir;
   for(int i=0;i<158;i++){
     vec3 v=p+dir*dist;
     if(dist>limit||v.y>cut||v.y>28.||v.y< -2.)break;
     vec3 a=v+vec3(56,2,52);
     if(any(lessThan(a,vec3(0)))||any(greaterThanEqual(a,vec3(112,32,104))))break;
     int hit=int(.5+255.*texelFetch(coarse,ivec3(a),0).r);
     bool inside=hit==255;
     if(inside){
       a=(v+vec3(10,2,8))*8.;
       hit=int(.5+255.*texelFetch(fine,ivec3(a),0).r);
     }else if(cut<20.&&hit!=0)break;
     if(hit!=0)return hit;
     vec3 d=(edge-fract(a))*s*l;
     float nearest=min(d.x,min(d.y,d.z));
     hitNormal=-s*vec3(equal(d,vec3(nearest)));
     dist+=nearest*(inside?.125:1.)+.0001;
   }
   return 0;
 }
 void main(){
   vec2 size=vec2(textureSize(depthMap,0));
   vec2 uv=(floor(q*size)+.5)/size;
   float dep=texture2D(depthMap,uv).r;
   if(dep>=1.){gl_FragColor=vec4(0.);return;}
   vec4 wp=inv*vec4(uv*2.-1.,dep*2.-1.,1.);
   vec3 p=wp.xyz/wp.w;
   vec4 surface=texture2D(albedo,uv);
   int packedFace=int(surface.a*255.+.5);
   int face=packedFace%6;
   vec3 n=vec3(equal(ivec3(face/2),ivec3(0,1,2)))*(face%2==1?1.:-1.);
   vec4 props=texture2D(channels,tileUV(packedFace/6));
   float rough=props.g,metal=props.b;
   vec3 view=normalize(eye-p);
   vec3 start=p+n*.135;
   seed=fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))+.618034*frame)*212.07;
   vec3 sun=normalize(sunDir+.016*jitter());
   float d;vec3 base=surface.rgb;
   vec3 f0=mix(vec3(.04),base,metal);
   vec3 diffuse=base*(1.-metal);
   float inside=1.-smoothstep(.85,1.12,max(abs(p.x)/8.,abs(p.z)/5.));
   inside*=1.-smoothstep(8.,10.,p.y);
   vec3 radiance=night?vec3(.098,.109,.16):vec3(.29,.30,.34);
   radiance*=1.-.25*inside;
   if(!night){
     // Open woodland receives more scattered skylight. Thin leaves also
     // transmit some warm light when seen from beneath the canopy.
     radiance+=(1.-inside)*vec3(.21,.26,.32);
     radiance+=props.a*(1.-inside)*vec3(.44,.51,.21)*(.45+max(0.,dot(-view,sun)));
   }
   vec3 highlights=vec3(0.);
   // Sample the actual long windows rather than giving every indoor wall skylight.
   if(inside>0.){
     bool loft=p.y>4.;
     bool back=n.z<0.|| (n.z==0.&&p.z<0.);
     float wx=loft?(back?.67:-.33):(back?5.67:p.x< -1.?-3.:p.x<2.5?.67:5.);
     vec3 windowPos=vec3(wx,loft?6.6:2.18,back?-4.8:4.8);
     vec3 dir=windowPos-start;
     float len=length(dir);
     vec3 l=normalize(dir);
     float cosine=max(0.,dot(n,l));
     if(cosine>.0&&ray(start,normalize(dir+jitter()*vec3(.52,.83,0.)),len-.16,d)==0){
       vec3 light=(night?vec3(.13,.24,.54):vec3(.72,.93,1.18))*cosine*inside*9./(4.+len*len);
       radiance+=light;
       highlights+=light*spec(n,view,l,max(rough,.42),f0);
     }
   }
   float cosSun=max(0.,dot(n,sun));
   if(cosSun>.0 && ray(start,sun,24.,d)==0){
     vec3 direct=cosSun*(night?vec3(.14,.2,.38):vec3(3.25,2.8,2.05));
     radiance+=direct;
     highlights+=direct*spec(n,view,sun,rough,f0);
   }
   vec3 hemi=normalize(n+normalize(jitter()));
   int bounce=ray(start,hemi,8.,d);
   if(bounce==0)radiance+=(.65+.35*hemi.y)*(night?vec3(.08,.13,.23):
     vec3(.32,.34,.35)+.52*min(skyRadiance(hemi,false),vec3(1.5)));
   else {
     vec3 bn=hitNormal;
     vec3 bp=start+hemi*d+bn*.035;
     float ao=smoothstep(.0,.95,d);
     radiance*=mix(.48,1.,ao);
     vec3 incident=night?vec3(.14,.105,.09):vec3(.31,.27,.23);
     float nl=max(0.,dot(bn,sun));
     if(!night&&nl>0.&&ray(bp,sun,18.,d)==0)incident+=nl*vec3(.88,.68,.45);
     radiance+=color(bounce)*incident*(.45+.55*ao);
   }
   if(p.x> -15.&&p.x<24.&&abs(p.z)<9.){
     for(int j=0;j<${fixtures.length};j++){
       vec3 delta=bulbs[j]-start;
       float len=length(delta);
       if(len>=5.6||bulbs[j].y>cut||dot(delta,n)<=0.)continue;
       vec3 l=normalize(delta);
       float visible=ray(start,normalize(delta+jitter()*.115),len-.35,d)==0?1.:.055;
       float power=(j>=9?1.5:j==1?3.1:8.5)*(night?1.1:1.)*(1.-smoothstep(2.25,5.45,len));
       vec3 direct=vec3(1.,.58,.23)*visible*dot(l,n)*power/(.38+len*len);
       radiance+=direct;
       highlights+=direct*spec(n,view,l,rough,f0);
     }
   }
   if(rough<.5){
     vec3 reflected=normalize(reflect(-view,n)+rough*rough*.64*jitter());
     int hit=ray(start,reflected,10.,d);
     vec3 env=hit==0?skyRadiance(reflected,night):color(hit)*(night?.56:.95);
     vec3 fresnel=mix(f0,vec3(1.),pow(1.-clamp(dot(n,view),0.,1.),5.));
     highlights+=mix(env,radiance*.55,rough)*fresnel*(1.-rough*.65);
   }
   vec3 result=diffuse*radiance+highlights;
   result+=props.r*(base*3.+vec3(3.8,1.42,.25));
   // Preserve full-resolution albedo in the resolve pass. The bias also keeps
   // reflected light on near-black materials. Store inverse distance for rejection.
   vec3 signal=result/(base+.12);
   if(weight<1.){
     vec4 prev=previous*vec4(p,1.);
     vec2 oldUV=moving?prev.xy/prev.w*.5+.5:q;
     if(prev.w>0.&&all(greaterThanEqual(oldUV,vec2(0)))&&all(lessThan(oldUV,vec2(1)))){
       ivec2 extent=textureSize(last,0);
       vec4 h=texelFetch(last,ivec2(oldUV*vec2(extent)),0);
       if(!moving||abs(h.a*(prev.w+1.)-1.)<.009){
         vec3 old=h.rgb/max(vec3(.001),1.-h.rgb);
         if(moving)old=clamp(old,signal*.26-.1,signal*2.5+.28);
         signal=mix(old,signal,weight);
       }
     }
   }
   gl_FragColor=vec4(signal/(1.+signal),wp.w/(1.+wp.w));
 }`,
  });
  // Only visible light-emitting texels contribute to the bloom mask. White
  // walls and the sky stay out of it, even in bright sunlight.
  const glow = new T.WebGLRenderTarget(1, 1, { depthBuffer: false });
  const scratch = glow.clone();
  const emit = new T.ShaderMaterial({
    uniforms: { albedo: uniforms.albedo, channels: uniforms.channels, depthMap: uniforms.depthMap },
    vertexShader: vert,
    fragmentShader: `
      varying vec2 q;
      uniform sampler2D albedo,channels,depthMap;
      void main(){
        float energy=0.;
        vec2 pixel=1./vec2(textureSize(albedo,0));
        for(int y=0;y<4;y++)for(int x=0;x<4;x++){
          vec2 uv=q+(vec2(x,y)-1.5)*pixel;
          int tile=int(texture2D(albedo,uv).a*255.+.5)/6;
          if(texture2D(depthMap,uv).r<1.)
            energy+=texelFetch(channels,ivec2(tile%8,7-tile/8),0).r;
        }
        gl_FragColor=vec4(vec3(energy/16.),1.);
      }`,
  });
  const blur = new T.ShaderMaterial({
    uniforms: { src: { value: glow.texture }, axis: { value: new T.Vector2() } },
    vertexShader: vert,
    fragmentShader: `
      varying vec2 q;
      uniform sampler2D src;
      uniform vec2 axis;
      void main(){
        vec2 stride=axis/vec2(textureSize(src,0));
        float value=0.;
        float total=0.;
        for(int i=-10;i<=10;i++){
          float w=exp(-.024*float(i*i));
          value+=w*texture2D(src,q+float(i)*stride).r;
          total+=w;
        }
        gl_FragColor=vec4(vec3(value/total),1.);
      }`,
  });
  // The forest and the sun are fixed, so a single orthographic depth pass
  // suffices for every camera position. Cutaway mode bypasses this volume.
  const solarCamera = new T.OrthographicCamera(-66, 66, 66, -66, 1, 160);
  solarCamera.position.copy(sunlight).multiplyScalar(80);
  solarCamera.lookAt(0, 0, 0);
  const solar = new T.WebGLRenderTarget(2048, 2048, {
    depthTexture: new T.DepthTexture(2048, 2048, T.UnsignedIntType),
  });
  renderer.setRenderTarget(solar);
  scene.overrideMaterial = material;
  renderer.render(scene, solarCamera);
  scene.overrideMaterial = null;
  renderer.setRenderTarget(null);
  const beams = new T.WebGLRenderTarget(1, 1, { depthBuffer: false });
  const scatter = new T.ShaderMaterial({
    uniforms: {
      eye: uniforms.eye,
      inv: uniforms.inv,
      depthMap: uniforms.depthMap,
      sunDir: uniforms.sunDir,
      sunDepth: { value: solar.depthTexture },
      lightSpace: {
        value: new T.Matrix4().multiplyMatrices(
          solarCamera.projectionMatrix,
          solarCamera.matrixWorldInverse,
        ),
      },
    },
    vertexShader: vert,
    fragmentShader: shafts,
  });
  const present = new T.ShaderMaterial({
    uniforms: {
      img: { value: sample.texture },
      albedo: uniforms.albedo,
      depthMap: uniforms.depthMap,
      night: uniforms.night,
      sunDir: uniforms.sunDir,
      inv: uniforms.inv,
      eye: uniforms.eye,
      glowMap: { value: glow.texture },
      beams: { value: beams.texture },
      traced: { value: true },
      cut: uniforms.cut,
      nearFar: { value: new T.Vector2(camera.near, camera.far) },
    },
    vertexShader: vert,
    fragmentShader: `
 varying vec2 q;uniform sampler2D img,albedo,depthMap,glowMap;
 uniform bool night,traced;uniform vec2 nearFar;
 uniform sampler2D beams; uniform float cut;
 uniform mat4 inv;uniform vec3 eye;
 ${atmosphere}
 void main(){
  vec4 surface=texture2D(albedo,q);
  float dep=texture2D(depthMap,q).r;
  vec3 c=vec3(0.);
  if(traced && dep<1.){
    vec2 size=vec2(textureSize(img,0));
    vec2 p=q*size-.5;
    float z=nearFar.x*nearFar.y/mix(nearFar.y,nearFar.x,dep);
    vec3 sum=vec3(0.);float total=0.;
    // Gather only rays from the same surface, preserving thin lettering and railings.
    for(int i=0;i<9;i++){
      vec2 texel=floor(p+.5)+vec2(i%3,i/3)-1.;
      vec2 coord=(texel+.5)/size;
      vec4 tap=texture2D(img,coord);
      vec2 delta=texel-p;
      float err=abs(tap.a*(z+1.)-1.);
      float matchFace=abs(texture2D(albedo,coord).a-surface.a)<.002?1.:.003;
      float k=exp(-.68*dot(delta,delta))*matchFace/(1.+3000.*err*err);
      sum+=k*tap.rgb/max(vec3(.001),1.-tap.rgb);
      total+=k;
    }
    c=mix(surface.rgb*(night?.2:.48),(surface.rgb+.12)*sum/total,smoothstep(.0001,.012,total));
  }
  if(traced){
    c+=vec3(1.,.48,.125)*texture2D(glowMap,q).r*(night?1.65:1.22);
    c=1.23*c/(1.+1.14*c);
    c*=1.-.22*dot(q-.5,q-.5);
  }else c=surface.rgb;
  if(dep>=1.){
    vec4 farPoint=inv*vec4(q*2.-1.,1.,1.);
    c=skyDisplay(normalize(farPoint.xyz-eye*farPoint.w),night);
  }
  if(!night && cut>20.){
    float amount=texture2D(beams,q).r;
    c=mix(c,vec3(1.,.864,.60),amount*(dep>=1.?.38:1.));
  }
  gl_FragColor=vec4(c,1.);
  #include <colorspace_fragment>
 }`,
  });
  const plane = new T.Mesh(new T.PlaneGeometry(2, 2), trace);
  plane.frustumCulled = false;
  pass.add(plane);
  const size = new T.Vector2();
  let frame = 0,
    still = 0,
    lastTime = 0,
    consecutive = 0,
    elapsed = 0;
  let budget = 420000;
  function reset() {
    frame = still = consecutive = elapsed = 0;
  }
  function render(ms: number, night: boolean, cut: number, changed: boolean, traced: boolean) {
    const { x, y } = renderer.getDrawingBufferSize(size);
    if (
      night !== uniforms.night.value ||
      cut !== uniforms.cut.value ||
      x !== gbuffer.width ||
      y !== gbuffer.height
    )
      reset();
    // Adapt only the ray budget during sustained motion. A gap after an idle
    // period should not be mistaken for a slow GPU.
    const dt = ms - lastTime;
    if (changed && frame && !still && dt > 0 && dt < 250) {
      elapsed += dt;
      if (++consecutive === 8) {
        const mean = elapsed / consecutive;
        if (mean > 20) budget = Math.max(90000, Math.round(budget * 0.7));
        else if (mean < 17.5) budget = Math.min(1000000, Math.round(budget * 1.12));
        consecutive = elapsed = 0;
      }
    } else consecutive = elapsed = 0;
    lastTime = ms;
    if (changed || !frame) {
      still = 0;
      gbuffer.setSize(x, y);
      scene.overrideMaterial = traced ? material : null;
      renderer.setRenderTarget(gbuffer);
      renderer.render(scene, camera);
      scene.overrideMaterial = null;
      uniforms.inv.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
      uniforms.night.value = night;
      uniforms.cut.value = cut;
      present.uniforms.traced.value = traced;
      if (!night && cut > 20) {
        beams.setSize(Math.ceil(x / 3), Math.ceil(y / 3));
        plane.material = scatter;
        renderer.setRenderTarget(beams);
        renderer.render(pass, ortho);
      }
      if (!traced) {
        reset();
        plane.material = present;
        renderer.setRenderTarget(null);
        renderer.render(pass, ortho);
        return;
      }
      const w = Math.ceil(x / 4),
        h = Math.ceil(y / 4);
      glow.setSize(w, h);
      scratch.setSize(w, h);
      plane.material = emit;
      renderer.setRenderTarget(glow);
      renderer.render(pass, ortho);
      plane.material = blur;
      const radius = Math.max(0.65, y / 840);
      blur.uniforms.src.value = glow.texture;
      blur.uniforms.axis.value.set(radius, 0);
      renderer.setRenderTarget(scratch);
      renderer.render(pass, ortho);
      blur.uniforms.src.value = scratch.texture;
      blur.uniforms.axis.value.set(0, radius);
      renderer.setRenderTarget(glow);
      renderer.render(pass, ortho);
    } else still++;
    const [a, b] = frame % 2 ? [sample, history] : [history, sample];
    const scale = Math.min(1, Math.sqrt((still >= 3 ? 1500000 : budget) / (x * y)));
    const width = Math.max(1, Math.round(x * scale)),
      height = Math.max(1, Math.round(y * scale));
    const reproject = changed || width !== a.width || height !== a.height;
    b.setSize(width, height);
    uniforms.frame.value = frame % 1024;
    uniforms.last.value = a.texture;
    uniforms.moving.value = reproject;
    uniforms.weight.value = !frame ? 1 : reproject ? 0.24 : 1 / (still + 1);
    plane.material = trace;
    renderer.setRenderTarget(b);
    renderer.render(pass, ortho);
    uniforms.previous.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    present.uniforms.img.value = b.texture;
    plane.material = present;
    renderer.setRenderTarget(null);
    renderer.render(pass, ortho);
    frame++;
  }
  return { render, finished: () => still >= 24 };
}
