// Mirrors sdk/worldgen/growth.mts in the generated chunk sampler.
export const javaGrowth = `
    static int axis(int q,int span){return Math.floorDiv(q*span+50,100);}
    Map<Integer,String> growth(int ox,int oz,Column[] cols,List<Site> nearby){
      Map<Integer,String> cells=new HashMap<>();
      Map<Integer,List<Site>> neighbours=new HashMap<>();
      Map<Integer,Column> extra=new HashMap<>();
      class Patch {
        List<Site> localSites(int x,int z){
          int a=(x>>4)-(ox>>4),b=(z>>4)-(oz>>4);
          if(a==0&&b==0)return nearby;
          return neighbours.computeIfAbsent(a+3*b,k->sites(x&~15,z&~15));
        }
        Column sample(int x,int z){
          int a=x-ox,b=z-oz;
          if(a>=0&&a<16&&b>=0&&b<16)return cols[b*16+a];
          return extra.computeIfAbsent(b*64+a,k->column(x,z,localSites(x,z)));
        }
        int i,j,step,x,z,slope;
        boolean low;
        Column base;
        long rand(int salt){return hash(i,j,7000+step*100+salt);}
        void paint(int dx,int dy,int dz,String id){
          int wx=x+dx,wz=z+dz;
          if(wx<ox||wx>ox+15||wz<oz||wz>oz+15)return;
          Column c=sample(wx,wz);
          if(c.entrance||low&&c.h<=t.sea||w.portal!=null&&dist(wx,wz,8,8)<=5)return;
          int y=(low?c.h:base.h)+dy+1;
          if(y<=Math.max(c.h,t.sea)||y>319)return;
          for(Site p:nearby)if(p.margin(wx,wz)<=0)return;
          int index=(wz-oz)*16+wx-ox;
          if(dy==0&&!low&&c.h>t.sea&&base.h-c.h<=slope)for(int h=c.h+1;h<y;h++)cells.put(h*256+index,id);
          cells.put(y*256+index,id);
        }
        void place(int reach){
          x=i*step+(int)(rand(0)%step);z=j*step+(int)(rand(1)%step);
          if(Math.max(Math.max(ox-x,x-ox-15),Math.max(oz-z,z-oz-15))>reach)return;
          base=sample(x,z);if(base.entrance||base.h<=t.sea)return;
          double total=0;Grove choice=null;
          for(int n=0;n<w.groves.length;n++){
            Grove g=w.groves[n];
            if(g.form==null||g.form.equals("ground")!=low||!g.biomes.isEmpty()&&!g.biomes.contains(base.b.id))continue;
            if(g.form.equals("tree")&&"ridge".equals(base.habitat)&&!"ridge".equals(g.habitat))continue;
            double affinity=g.habitat==null?1:g.habitat.equals(base.habitat)?1.65:.055;
            double patch=Math.max(0,.55+noise(x,z,low?18:41,300+n));
            double weight=Math.sqrt(g.attempts)*g.chance*patch*affinity;total+=weight;
            if(rand(100+n)/4294967296.*total<weight)choice=g;
          }
          double cover=(low?.72:.62)+.76*noise(x,z,low?12:28,low?381:382)+.49*noise(x,z,low?29:69,low?383:384);
          if(choice==null||rand(2)/4294967296.>=cover*Math.min(1.15,total*(low?.72:.43)))return;
          Tree v=choice.variants[(int)(rand(3)%choice.variants.length)];boolean tree=choice.form.equals("tree");
          if(!low&&!tree&&rand(15)/4294967296.>.1+noise(x,z,73,385))return;
          if(w.portal!=null&&dist(x,z,8,8)<=reach+5)return;
          for(Site p:localSites(x,z))if(p.margin(x,z)<=reach)return;
          slope=choice.maxSlope;
          for(int n=0;n<4;n++){
            Column c=sample(x+dx[n],z+dz[n]);
            if(c.entrance||Math.abs(c.h-base.h)>slope)return;
          }
          int scale=low?(v.height<4?100:70+(int)(rand(4)%45)):(tree?72:36)+(int)(rand(4)%(tree?62:45));
          double stature=!tree?1:"shelter".equals(base.habitat)?1.1:"slope".equals(base.habitat)?.72:1;
          scale=(int)Math.round(scale*stature);
          int height=Math.max(1,v.height*scale/100);
          if(base.h+height+3>319)return;
          int lean=low?0:Math.min(4,height/5);
          int windX=(int)(rand(5)%(2*lean+1))-lean, windZ=(int)(rand(6)%(2*lean+1))-lean;
          int spanX=low?80+(int)(rand(7)%21):82+(int)(rand(7)%59),spanZ=low?80+(int)(rand(8)%21):82+(int)(rand(8)%59);
          for(Box box:v.boxes[(int)(rand(9)%4)]){
            int lo=box.from[1]*scale/100,hi=Math.max(lo,(box.to[1]+1)*scale/100-1);
            int left=axis(box.from[0],spanX),right=Math.max(left,axis(box.to[0]+1,spanX)-1);
            int front=axis(box.from[2],spanZ),back=Math.max(front,axis(box.to[2]+1,spanZ)-1);
            for(int y=lo;y<=hi;y++){
              int u=y*windX/height,q=y*windZ/height;
              for(int a=left;a<=right;a++)for(int b=front;b<=back;b++)paint(a+u,y,b+q,box.block);
              if(box.block.equals(v.stem)&&y>lo){
                int px=(y-1)*windX/height,pz=(y-1)*windZ/height;
                if(px!=u||pz!=q){paint(left+px,y,front+pz,box.block);paint(left+u,y,front+pz,box.block);}
              }
            }
          }
          if(low)return;
          int count=1+(int)(rand(10)%(tree?4:3));
          for(int k=0;k<count;k++){
            long n=rand(11+k);int d=(int)((rand(16)+k)&3),vx=dx[d],vz=dz[d];
            if(tree&&v.stem!=null&&v.leaves.length>0){
              int y=height*(34+(int)((n>>>3)%35))/100,a=y*windX/height,b=y*windZ/height;
              int length=2+(int)((n>>>8)%(height>18?4:2));
              for(int u=0;u<=length;u++){
                paint(a+vx*u,y+(u>>1),b+vz*u,v.stem);
                if((u&1)!=0)paint(a+vx*u,y+(u>>1)+1,b+vz*u,v.stem);
              }
              String leaf=v.leaves[(int)((n>>>15)%v.leaves.length)];int r=height>14?2:1;
              for(int h=0;h<=1;h++)for(int u=-r;u<=r;u++)for(int q=-r;q<=r;q++)
                if(u*u+q*q+h*r<=r*r+1&&(u!=0||q!=0||h!=0))paint(a+vx*length+u,y+(length>>1)+h,b+vz*length+q,leaf);
            }else if(!tree){
              Box[] boxes=v.boxes[0];String id=boxes[(int)((n>>>9)%Math.min(4,boxes.length))].block;
              int h=height*(18+(int)((n>>>5)%45))/100;
              for(int y=0;y<=h;y++)for(int a=0;a<=(2*y<h?2:1);a++){
                int r=1+a+y*2/Math.max(1,h);paint(vx*r,y,vz*r,id);
                if(y<h-1)paint(vx*r+vz,y,vz*r-vx,id);
              }
            }
          }
        }
        final int[] dx={1,0,-1,0},dz={0,1,0,-1};
        void layer(int spacing){
          step=spacing;low=step==4;int reach=low?7:14;
          for(i=Math.floorDiv(ox-reach,step);i<=Math.floorDiv(ox+15+reach,step);i++)
            for(j=Math.floorDiv(oz-reach,step);j<=Math.floorDiv(oz+15+reach,step);j++)place(reach);
        }
      }
      Patch patch=new Patch();patch.layer(4);patch.layer(7);return cells;
    }
`;
