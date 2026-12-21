import * as T from "three";

// Share the sun direction between shadow maps, voxel rays and the visible disc.
export const sunlight = new T.Vector3(0.32, 1, 0.18).normalize();

export const atmosphere = `
 uniform vec3 sunDir;
 // Rayleigh extinction in inverse km for the three color bands.
 const vec3 betaR=vec3(.0058,.0135,.0331);
 vec3 skyRadiance(vec3 dir,bool dusk){
   float h=max(0.,dir.y);
   float mu=clamp(dot(dir,sunDir),-1.,1.);
   if(dusk){
     vec3 twilight=mix(vec3(.011,.027,.089),vec3(.27,.23,.32),exp(-h*5.));
     return twilight+vec3(.58,.19,.048)*pow(max(mu,0.),5.)*exp(-h*4.);
   }
   // Integrate single scattering over an exponential column, using optical
   // depth as the integration coordinate. Curvature limits the horizon path.
   float viewKm=8./sqrt(h*h+.003);
   float sunKm=8./sunDir.y;
   vec3 column=vec3(0.);
   for(int i=0;i<6;i++){
     float t=(float(i)+.5)/6.;
     column+=exp(-betaR*mix(sunKm,viewKm,t));
   }
   float phase=3./(16.*3.14159265)*(1.+mu*mu);
   vec3 light=42.*phase*betaR*viewKm*column/6.;
   light*=vec3(.34,.78,1.78);
   // Forward scattering around the solar disc is confined to the sunward sky.
   float angle=length(dir-sunDir);
   light+=vec3(1.,.89,.68)*(.0032/(.0009+angle*angle));
   light+=vec3(14.,11.,8.)*(1.-smoothstep(.009,.012,angle));
   return light*mix(.51,1.,smoothstep(-.58,0.,dir.y));
 }
 vec3 skyDisplay(vec3 dir,bool dusk){
   return 1.-exp(-skyRadiance(dir,dusk));
 }
`;

// Integrate light scattered toward the viewer up to the first visible surface.
// The sun-space depth test also accounts for occluders outside the viewport.
export const shafts = `
  varying vec2 q;
  uniform sampler2D depthMap, sunDepth;
  uniform mat4 inv, lightSpace;
  uniform vec3 eye, sunDir;
  // Model small gaps in the leaf cover below the resolution of the block
  // canopy. Project them in sun space, so shafts stay fixed as the camera moves.
  float gaps(vec2 p){
    vec2 f=fract(p);
    f=f*f*(3.-2.*f);
    vec4 ids=dot(floor(p),vec2(1.,157.))+vec4(0.,1.,157.,158.);
    vec4 a=fract(ids*.1031);
    a*=a+33.33;
    a=fract(a*(a+a));
    return mix(mix(a.x,a.y,f.x),mix(a.z,a.w,f.x),f.y);
  }
  void main(){
    float depth=texture2D(depthMap,q).r;
    vec4 world=inv*vec4(q*2.-1.,depth*2.-1.,1.);
    vec3 line=world.xyz/world.w-eye;
    vec3 dir=normalize(line);
    float mu=clamp(dot(dir,sunDir),0.,1.);
    float distanceToSurface=min(36.,length(line));
    float stepSize=distanceToSurface/36.;
    float jitter=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
    vec3 start=(lightSpace*vec4(eye,1.)).xyz*.5+.5;
    vec3 stride=(lightSpace*vec4(dir*stepSize,0.)).xyz*.5;
    float light=0.;
    for(int i=0;i<36;i++){
      float t=float(i)+jitter;
      vec3 samplePos=start+t*stride;
      if(any(lessThan(samplePos,vec3(0.)))||any(greaterThan(samplePos,vec3(1.))))continue;
      float y=eye.y+dir.y*t*stepSize;
      float density=(1.-smoothstep(6.,16.,y))*smoothstep(-1.,1.,y);
      float delta=texture2D(sunDepth,samplePos.xy).r-samplePos.z;
      vec2 crown=samplePos.xy*132.;
      float aperture=smoothstep(.57,.78,gaps(crown*1.45)*.64+gaps(crown*3.2)*.36);
      light+=smoothstep(-.00055,.00055,delta)*density*(.11+aperture*2.6);
    }
    float phase=.04+1.45*pow(mu,4.)+1.05*pow(mu,28.);
    float amount=1.-exp(-light*stepSize*phase*.017);
    gl_FragColor=vec4(vec3(amount),1.);
  }
`;
