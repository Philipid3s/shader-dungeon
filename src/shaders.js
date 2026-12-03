// GLSL sources. Two programs share one COMMON chunk (uniforms, camera basis,
// grid SDF, soft shadows, torch light, post-processing):
//  - WORLD: fullscreen triangle; DDA + plane tracing of the whole level. It also
//    writes gl_FragDepth with the same projection as the raster pass, so...
//  - DRONE: the seeded drone mesh, rasterised with an ordinary depth test, is
//    correctly hidden by walls and pillars.

const COMMON = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
uniform vec2 uRes;      // render target size in pixels
uniform float uTime;    // seconds
uniform vec3 uCam;      // eye position (x, y, z)
uniform vec2 uLook;     // yaw, pitch (radians)
uniform vec3 uTorch;    // torch light position
uniform float uFlick;   // torch intensity incl. flicker
uniform vec3 uExit;     // exit rune position (floor level)
uniform vec3 uDrone;    // drone position (its eye is a small blue light)
uniform usampler2D uMap;// grid: 0 floor, 1 brick, 2 moss, 3 pillar, 4 exit
uniform ivec2 uMapSize;

const float CEIL = 1.0;   // ceiling height (cells are 1x1)
const float PR = 0.17;    // pillar radius
const float FOCAL = .85;  // ray spread: rd = f + FOCAL*(uv.x*r + uv.y*u)
const float NEAR = .02, FAR = 100.;
const vec3 TORCH = vec3(1.0, 0.55, 0.22);
const vec3 RUNE = vec3(0.25, 0.9, 0.8);
const vec3 EYE = vec3(0.3, 0.6, 1.0);
const vec3 FOG = vec3(0.012, 0.010, 0.012);

float hash12(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float vnoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(hash12(i),hash12(i+vec2(1,0)),f.x),mix(hash12(i+vec2(0,1)),hash12(i+1.),f.x),f.y);}
float fbm(vec2 p){return .5*vnoise(p)+.3*vnoise(p*2.3+7.1)+.2*vnoise(p*5.1+3.7);}

// Camera basis from yaw/pitch. r is "right" so the view matches the top-down MAP drawing.
void basis(out vec3 f, out vec3 r, out vec3 u){
  float cy=cos(uLook.x), sy=sin(uLook.x), cp=cos(uLook.y), sp=sin(uLook.y);
  f=vec3(cp*sy,sp,cp*cy); r=vec3(-cy,0.,sy); u=cross(r,f);
}
// Window depth of a point at view distance z (along f), GL perspective convention.
float depthOf(float z){
  float ndc=(FAR+NEAR)/(FAR-NEAR)-2.*FAR*NEAR/((FAR-NEAR)*max(z,NEAR));
  return clamp(ndc*.5+.5,0.,1.);
}

uint cellAt(ivec2 c){
  if(any(lessThan(c,ivec2(0)))||any(greaterThanEqual(c,uMapSize))) return 1u;
  return texelFetch(uMap,c,0).r;
}

// SDF of the grid: boxes / pillars in the 3x3 neighbourhood. Walls are full
// height, so a 2D distance in xz is exact for them.
float sdWalls(vec3 p){
  ivec2 c=ivec2(floor(p.xz)); float d=1e3;
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){
    ivec2 q=c+ivec2(i,j); uint k=cellAt(q);
    vec2 lp=p.xz-(vec2(q)+.5);
    if(k==1u||k==2u){ vec2 b=abs(lp)-.5; d=min(d,length(max(b,0.))+min(max(b.x,b.y),0.)); }
    else if(k==3u) d=min(d,length(lp)-PR);
  }
  return d;
}

// Cheap soft shadow: sphere-trace the SDF towards the light, keep the smallest
// h/t ratio as penumbra estimate. Steps are capped below one cell, so the 3x3
// neighbourhood in sdWalls is enough not to skip a wall.
float softShadow(vec3 ro, vec3 rd, float maxT){
  float res=1., t=.03;
  for(int i=0;i<20;i++){
    float h=sdWalls(ro+rd*t);
    res=min(res,10.*h/t);
    t+=clamp(h,.03,.3);
    if(res<.01||t>maxT) break;
  }
  return clamp(res,0.,1.);
}

// Torch (shadowed, Lambert + Blinn), exit rune and drone eye (both unshadowed).
vec3 shade(vec3 p, vec3 n, vec3 rd, vec3 alb, float spec){
  vec3 L=uTorch-p; float dl=length(L); vec3 l=L/dl;
  float att=uFlick/(1.+dl*dl*5.);
  float diff=max(dot(n,l),0.);
  float sh=0.;
  if(diff>0.&&att>.004) sh=softShadow(p+n*.015,l,dl-.05);
  vec3 h=normalize(l-rd);
  float sp=pow(max(dot(n,h),0.),24.)*spec;
  vec3 col=(alb*diff+sp)*TORCH*att*sh*2.4;
  vec3 Le=uExit+vec3(0,.05,0)-p; float de=length(Le);
  col+=alb*RUNE*max(dot(n,Le/de),0.)*.25/(1.+de*de*3.);
  vec3 Ld=uDrone-vec3(0,.12,0)-p; float dd=length(Ld);
  col+=alb*EYE*max(dot(n,Ld/max(dd,1e-3)),0.)*.12/(1.+dd*dd*6.);
  return col;
}

// Distance fog (faintly warmed by the torch), ACES-fit tone map, vignette, gamma, dither.
vec3 post(vec3 col, float t){
  vec2 uv=(gl_FragCoord.xy*2.-uRes)/uRes.y;
  col=mix(col,FOG+TORCH*uFlick*.025/(1.+t*t),1.-exp(-t*.28));
  col=col*(2.51*col+.03)/(col*(2.43*col+.59)+.14);
  col*=1.-.35*dot(uv*.6,uv*.6);
  col=pow(clamp(col,0.,1.),vec3(1./2.2));
  return col+(hash12(gl_FragCoord.xy+fract(uTime)*91.)-.5)/255.;
}
`;

export const WORLD_VS = `#version 300 es
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0,1);}`;

export const WORLD_FS = COMMON + `
uniform sampler2D uFloor; // seeded flagstones: rgb linear albedo, a = mortar mask
uniform float uFloorTile; // world units per floor texture tile
uniform vec2 uSeedOff;    // seed-dependent offset for the in-shader brick hash
out vec4 fragColor;

// Primary visibility: DDA grid traversal (exact, O(cells crossed)). Full-height
// boxes need no y test; pillars get an analytic ray/circle test in their cell.
float traceGrid(vec3 ro, vec3 rd, float tMax, out vec3 n, out uint kind){
  vec2 p = ro.xz;
  vec2 d = vec2(abs(rd.x)<1e-5?1e-5:rd.x, abs(rd.z)<1e-5?1e-5:rd.z);
  ivec2 c = ivec2(floor(p));
  ivec2 st = ivec2(sign(d));
  vec2 tDelta = abs(1./d);
  vec2 tSide = (vec2(c) + max(vec2(st),0.) - p) / d;
  float t = 0.; vec2 nn = vec2(0);
  for(int i=0;i<96;i++){
    uint k = cellAt(c);
    if(k==1u||k==2u){ if(i>0){ n=vec3(nn.x,0,nn.y); kind=k; return t; } }
    else if(k==3u){
      vec2 oc = p-(vec2(c)+.5);
      float a=dot(d,d), b=dot(oc,d), h=b*b-a*(dot(oc,oc)-PR*PR);
      if(h>0.){ float tp=(-b-sqrt(h))/a;
        if(tp>0. && tp<=min(tSide.x,tSide.y)){ vec2 q=normalize(oc+d*tp); n=vec3(q.x,0,q.y); kind=3u; return tp; } }
    }
    if(t>tMax) break;
    if(tSide.x<tSide.y){ t=tSide.x; tSide.x+=tDelta.x; c.x+=st.x; nn=vec2(-float(st.x),0.); }
    else               { t=tSide.y; tSide.y+=tDelta.y; c.y+=st.y; nn=vec2(0.,-float(st.y)); }
  }
  kind=0u; return 1e9;
}

// Brick pattern on a wall face; returns albedo, writes mortar mask to m.
vec3 brick(vec2 uv, float moss, out float m){
  vec2 s=vec2(4.,8.);                       // bricks per cell (u) and rows (v)
  vec2 b=uv*s; float row=floor(b.y);
  b.x+=mod(row,2.)*.5;
  vec2 id=floor(b), f=fract(b);
  vec2 e=min(f,1.-f)/s;                     // distance to joint in cell units
  m=smoothstep(.006,.016,min(e.x*.5,e.y));
  float h=hash12(id+floor(uv*.999)*17.+uSeedOff);
  vec3 c=mix(vec3(.36,.30,.25),vec3(.52,.43,.33),h)*(.75+.5*fbm(uv*9.+uSeedOff));
  c=mix(vec3(.12,.11,.10),c,m);
  float g=smoothstep(.45,.75,fbm(uv*3.+3.+uSeedOff)*moss+(1.-uv.y)*.25*moss);
  return mix(c,vec3(.13,.24,.08)*(.6+.6*fbm(uv*14.)),g*moss);
}

void main(){
  vec2 uv=(gl_FragCoord.xy*2.-uRes)/uRes.y;
  vec3 f,r,u; basis(f,r,u);
  vec3 ro=uCam, rd=normalize(f+FOCAL*(uv.x*r+uv.y*u));

  // floor / ceiling planes, then walls (DDA stops at the plane distance)
  float tPlane = rd.y<0. ? -ro.y/rd.y : (CEIL-ro.y)/max(rd.y,1e-5);
  vec3 n; uint kind;
  float t=traceGrid(ro,rd,tPlane,n,kind);
  int mat; // 0 floor, 1 ceiling, 2 wall, 3 pillar
  if(t<tPlane){ mat = kind==3u?3:2; }
  else { t=tPlane; mat = rd.y<0.?0:1; n=vec3(0.,rd.y<0.?1.:-1.,0.); }
  vec3 p=ro+rd*t;

  vec3 alb; float mortar=1., spec=.15, ao=1.; vec3 emis=vec3(0);
  ivec2 cell=ivec2(floor(p.xz-n.xz*.01));
  if(mat==2){
    vec2 fuv=vec2(abs(n.x)>.5?p.z:p.x,p.y);
    alb=brick(fuv,kind==2u?1.:.15,mortar);
    ao=smoothstep(0.,.25,p.y)*.6+.4; ao*=smoothstep(0.,.15,CEIL-p.y)*.4+.6;
  } else if(mat==3){
    float a=atan(n.z,n.x);
    alb=brick(vec2(a*.35,p.y),.3,mortar)*.9;
    ao=smoothstep(0.,.25,p.y)*.6+.4;
  } else if(mat==0){
    vec4 fl=texture(uFloor,p.xz/uFloorTile);
    alb=fl.rgb; mortar=fl.a;
    ao=clamp(sdWalls(p)*4.+.3,0.,1.);
    spec=.35*mortar; // slightly wet flagstones
    if(cellAt(cell)==4u){ // exit rune
      vec2 q=p.xz-uExit.xz; float rr=length(q), an=atan(q.y,q.x);
      float ring=smoothstep(.02,0.,abs(rr-.32))+smoothstep(.015,0.,abs(rr-.22));
      float spokes=smoothstep(.04,0.,abs(sin(an*3.+uTime*.5)))*step(rr,.22);
      emis=RUNE*(ring+spokes*.7)*(1.6+.6*sin(uTime*3.));
    }
  } else {
    // ceiling: rough stone with a wooden beam on every cell edge along x
    alb=vec3(.16,.14,.13)*(.6+.8*fbm(p.xz*4.));
    float beam=smoothstep(.08,.06,abs(fract(p.z)-.5)-.38);
    alb=mix(alb,vec3(.22,.13,.07)*(.7+.5*vnoise(vec2(p.x*20.,p.z*2.))),beam);
    ao=clamp(sdWalls(p)*3.+.4,0.,1.);
  }

  vec3 col=shade(p,n,rd,alb,spec*mortar);
  col+=alb*vec3(.02,.022,.03)*ao;   // cold ambient
  col*=mix(1.,ao,.7);
  col+=emis;
  fragColor=vec4(post(col,t),1);
  gl_FragDepth=depthOf(t*dot(rd,f));
}`;

export const DRONE_VS = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform vec2 uLook;
uniform vec3 uCam;
uniform vec3 uDrone;   // world position
uniform float uSpin;   // yaw of the drone
uniform float uScale;
in vec3 aPos; in vec3 aNrm; in vec2 aUv; in float aGlow;
out vec3 vP; out vec3 vN; out vec2 vUv; out float vGlow;
const float FOCAL = .85, NEAR = .02, FAR = 100.;
void main(){
  float c=cos(uSpin), s=sin(uSpin);
  mat3 R=mat3(c,0,-s, 0,1,0, s,0,c);
  vP=uDrone+R*aPos*uScale; vN=R*aNrm; vUv=aUv; vGlow=aGlow;
  float cy=cos(uLook.x), sy=sin(uLook.x), cp=cos(uLook.y), sp=sin(uLook.y);
  vec3 f=vec3(cp*sy,sp,cp*cy), r=vec3(-cy,0.,sy), u=cross(r,f);
  vec3 v=vP-uCam; float z=dot(v,f);
  // Same projection the world shader inverts: uv = (x, y) / (FOCAL * z).
  gl_Position=vec4(dot(v,r)/(FOCAL*uRes.x/uRes.y), dot(v,u)/FOCAL, ((FAR+NEAR)*z-2.*FAR*NEAR)/(FAR-NEAR), z);
}`;

export const DRONE_FS = COMMON + `
uniform sampler2D uMetal;
in vec3 vP; in vec3 vN; in vec2 vUv; in float vGlow;
out vec4 fragColor;
void main(){
  vec3 rd=normalize(vP-uCam);
  vec3 n=normalize(vN); if(dot(n,rd)>0.) n=-n;   // two-sided blades
  vec3 alb=texture(uMetal,vUv).rgb*vec3(.6,.75,1.1);
  vec3 col=shade(vP,n,rd,alb,.6);
  col+=alb*vec3(.02,.022,.03);
  col+=EYE*(pow(vGlow,3.)*(2.5+.8*sin(uTime*5.))+.06);
  fragColor=vec4(post(col,length(vP-uCam)),1);
}`;
