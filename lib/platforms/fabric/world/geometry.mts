export const planeGeometry = `  private record Plane(Vec3 center, Vec3 normal, Vec3 right, Vec3 up, double width, double height) {
    net.minecraft.world.phys.AABB bounds(){
      Vec3 a=right.scale(width*.5),b=up.scale(height*.5);
      return new net.minecraft.world.phys.AABB(center,center).inflate(
        Math.abs(a.x)+Math.abs(b.x)+.001,Math.abs(a.y)+Math.abs(b.y)+.001,Math.abs(a.z)+Math.abs(b.z)+.001);
    }
    static Plane read(JsonObject p){
      Vec3 n=vector(p.getAsJsonObject("normal")).normalize();
      Vec3 up=vector(p.getAsJsonObject("up")).normalize();
      return new Plane(vector(p.getAsJsonObject("center")),n,up.cross(n).normalize(),up,
        p.get("width").getAsDouble(),p.get("height").getAsDouble());
    }
  }
  private Vec3 rotate(Vec3 v){
    return window.right.scale(-v.dot(screen.right)).add(window.up.scale(v.dot(screen.up)))
      .add(window.normal.scale(-v.dot(screen.normal)));
  }
  private static org.joml.Quaternionf orientation(Vec3 forward,Vec3 up){
    return new org.joml.Quaternionf().lookAlong(forward.toVector3f(),up.toVector3f()).conjugate();
  }
  private static void apply(Camera camera,org.joml.Quaternionf q){
    camera.rotation().set(q);
    q.transform(camera.getLookVector().set(0,0,-1));
    q.transform(camera.getUpVector().set(0,1,0));
    q.transform(camera.getLeftVector().set(-1,0,0));
  }
  private static Vec3 vector(JsonObject v){return new Vec3(v.get("x").getAsDouble(),v.get("y").getAsDouble(),v.get("z").getAsDouble());}`;

export const warpMesh = `  private record Warp(int steps,double fadeDistance,float[] uv) {
    static Warp read(JsonObject data){
      int n=data.get("steps").getAsInt();
      var points=data.getAsJsonArray("uv");
      if(n<1||n>32||points.size()!=(n+1)*(n+1))throw new IllegalArgumentException("Invalid view warp");
      float[] uv=new float[2*points.size()];
      for(int i=0;i<points.size();i++){
        int packed=(int)points.get(i).getAsLong();
        uv[2*i]=(packed>>>16)/65535f;
        uv[2*i+1]=(packed&65535)/65535f;
      }
      return new Warp(n,data.get("fadeDistance").getAsDouble(),uv);
    }
    float strength(double distance){
      if(fadeDistance<=0)return 1;
      // Leave the near-plane handoff completely unwarped.
      double t=Math.clamp((distance/fadeDistance-.25)/.75,0,1);
      return (float)(t*t*(3-2*t));
    }
    void draw(BufferBuilder buffer,Matrix4f matrix,Vec3 center,Vec3 axis,Vec3 vertical,float strength){
      for(int y=0;y<steps;y++)for(int x=0;x<steps;x++){
        for(int k=0;k<4;k++){
          int ix=x+((k==1||k==2)?1:0),iy=y+(k>=2?1:0);
          int index=2*(iy*(steps+1)+ix);
          float u=(float)ix/steps,v=(float)iy/steps;
          buffer.addVertex(matrix,(float)(center.x+axis.x*(u-.5)+vertical.x*(v-.5)),
            (float)(center.y+axis.y*(u-.5)+vertical.y*(v-.5)),
            (float)(center.z+axis.z*(u-.5)+vertical.z*(v-.5))).setUv(u+strength*(uv[index]-u),v+strength*(uv[index+1]-v));
        }
      }
    }
  }`;

export const viewGrid = `  private record Grid(Vec3 min,Vec3 size,int count,Vec3[] points) {
    static Grid read(JsonObject data){
      int n=data.get("count").getAsInt();
      var a=data.getAsJsonArray("points");
      if(n<2||n>8||a.size()!=3*n*n*n)throw new IllegalArgumentException("Invalid view grid");
      Vec3[] values=new Vec3[n*n*n];
      for(int i=0;i<values.length;i++)values[i]=new Vec3(a.get(i*3).getAsDouble(),a.get(i*3+1).getAsDouble(),a.get(i*3+2).getAsDouble());
      return new Grid(vector(data.getAsJsonObject("min")),vector(data.getAsJsonObject("size")),n,values);
    }
    Vec3 map(Vec3 p){
      Vec3 v=p.subtract(min).multiply(1/size.x,1/size.y,1/size.z).scale(count-1);
      if(v.x<0||v.y<0||v.z<0||v.x>count-1||v.y>count-1||v.z>count-1)return null;
      int x=Math.min(count-2,(int)v.x),y=Math.min(count-2,(int)v.y),z=Math.min(count-2,(int)v.z);
      Vec3 result=Vec3.ZERO;
      for(int i=0;i<8;i++){
        int a=i&1,b=(i>>1)&1,c=i>>2;
        double w=(a==0?1-v.x+x:v.x-x)*(b==0?1-v.y+y:v.y-y)*(c==0?1-v.z+z:v.z-z);
        result=result.add(points[x+a+count*(y+b+count*(z+c))].scale(w));
      }
      return result;
    }
  }`;
