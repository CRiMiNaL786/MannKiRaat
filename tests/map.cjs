const fs=require('fs'),assert=require('assert'),vm=require('vm');
const path=require('path'); const src=fs.readFileSync(path.join(__dirname,'../js/game.js'),'utf8');

function region(a,b){return src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)));}
let meshCount=0,instanceCount=0,lights=0;
class Vec {constructor(){this.x=0;this.y=0;this.z=0;}set(x,y,z){assert([x,y,z].every(Number.isFinite));Object.assign(this,{x,y,z});return this;}}
class Obj {constructor(){this.position=new Vec();this.rotation=new Vec();this.scale=new Vec();this.matrix={};this.instanceMatrix={};this.instanceColor={};this.color=new Color();}updateMatrix(){}setMatrixAt(i,m){}setColorAt(i,c){}computeBoundingSphere(){}}
class Color{constructor(v=0xffffff){this.v=v;}setHex(v){assert(Number.isFinite(v));this.v=v;return this;}multiplyScalar(){return this;}getHex(){return this.v;}}
class Inst extends Obj {constructor(g,m,count){super();assert(count>0);instanceCount+=count;}}
const ctx=new Proxy({}, {get(t,k){if(k==='measureText')return ()=>({width:10});if(k==='createLinearGradient'||k==='createRadialGradient')return ()=>({addColorStop(){}});return typeof t[k]==='undefined'?()=>{}:t[k];},set(t,k,v){t[k]=v;return true;}});
const document={createElement(){return {getContext(){return ctx}}}};
const scene={add(...objs){meshCount+=objs.length;}};
const THREE=new Proxy({Object3D:Obj,InstancedMesh:Inst,Color,SRGBColorSpace:'s',PointLight:class extends Obj{constructor(){super();lights++;}}},{get(t,k){return t[k]||class extends Obj{constructor(...args){super();}};}});
const env={console,THREE,document,scene,assert};
vm.createContext(env);
const code=region('    const TILE =','    // 2D Grid BFS Pathfinding')+
region('    function makePosterTex(', '    function makeBookshelfTex(')+
region('    const palaceObstacles =','    function buildInstancedMansion()')+
`
dressPalace();
for(const k of Object.keys(palaceTheme))palaceFloorTexture(k);
const clear=[];
let edges=0;
for(let r=0;r<ROWS;r++)for(let c=0;c<COLS;c++){
  if(isWall(r,c))continue;
  const w=gridToWorld(r,c,{});
  assert(!collidesWall(w.x,w.z,.5,false),'center blocked '+r+','+c);
  for(const [dr,dc] of [[1,0],[0,1]])if(!isWall(r+dr,c+dc)){
    for(let n=0;n<=20;n++){
      assert(!collidesWall(w.x+dc*TILE*n/20,w.z+dr*TILE*n/20,.5,false),'edge blocked '+r+','+c+' dir='+dr+','+dc+' sample='+n);
    } edges++;
  }
  if(MAP[r][c]==='W'){
    let ex=0,ez=1.35;
    if(!isWall(r,c+1)){ex=1.35;ez=0;}else if(!isWall(r,c-1)){ex=-1.35;ez=0;}else if(!isWall(r-1,c)){ex=0;ez=-1.35;}
    assert(!collidesWall(w.x+ex,w.z+ez,.5,false),'wardrobe exit obstructed '+r+','+c);
  }
  clear.push([r,c]);
}
const roomStats={};for(const [r,c] of clear){const id=getRoomByCell(r,c).id;roomStats[id]=(roomStats[id]||0)+1;}
console.log('walkable centers',clear.length,'unobstructed centerline edges',edges,'room count',Object.keys(roomStats).length,'fixture count',palaceFixtures.length,'furniture collision cells',palaceObstacles.size);
`;
vm.runInContext(code,env);
console.log('mock scene objects:',meshCount,'instanced geometry parts:',instanceCount,'additional point lights:',lights);
