import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export const files = name => new URL('assets/' + name, document.baseURI).href;
const closeCamera = new T.Vector3(.167,.161,.389);
const closeTarget = new T.Vector3(.005,.05,-.02);
const openCamera = new T.Vector3(.184,.227,.441);
const openTarget = new T.Vector3(-.011,.071,-.019);
const closeFov = 24.264, openFov = 2 * Math.atan(20.25 / 82) * 180 / Math.PI;
const xAxis = new T.Vector3(1,0,0), zAxis = new T.Vector3(0,0,1), up = new T.Vector3(0,1,0);
const rad = T.MathUtils.degToRad;
const noteHeight = event => (event.tooth - 8.5) / 17;
let modelPromise;
function getModel() {
  modelPromise ??= new GLTFLoader().loadAsync(files('capsule.glb')).then(glb=>glb.scene);
  return modelPromise;
}

function studio(element, table) {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('webgl2',{ antialias:true, powerPreference:'high-performance' });
  if (!context) throw new Error('WebGL 2 unavailable');
  const renderer = new T.WebGLRenderer({canvas,context});
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.75));
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = .95;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  element.replaceChildren(canvas);
  const world = new T.Scene();
  world.background = new T.Color(table ? 0x292523 : 0xe3e0d9);
  const generator = new T.PMREMGenerator(renderer), room = new RoomEnvironment();
  world.environment = generator.fromScene(room,.075).texture;
  world.environmentIntensity = table ? .65 : .9;
  room.dispose();
  generator.dispose();
  const light = new T.DirectionalLight(0xffd7b1,2.35);
  light.position.set(-.38,.42,.26);
  light.castShadow = true;
  light.shadow.mapSize.set(1536,1536);
  Object.assign(light.shadow.camera,{left:-.24,right:.24,top:.24,bottom:-.24,near:.02,far:1.2});
  light.shadow.normalBias=.00085;
  light.shadow.radius=3;
  world.add(light);
  const fill = new T.DirectionalLight(0xe4e8f4,.95);
  fill.position.set(.24,.23,.19);
  world.add(fill);
  const rim = new T.DirectionalLight(0xffe7d2,1.05);
  rim.position.set(0,.22,-.38);
  world.add(rim);
  const floor = new T.Mesh(new T.PlaneGeometry(5,5),new T.MeshStandardMaterial({color:table ? 0x413932 : 0xc1bfb6,roughness:.96}));
  floor.rotation.x=-Math.PI/2;
  floor.position.y=-.001;
  floor.receiveShadow=true;
  world.add(floor);
  const camera = new T.PerspectiveCamera(table ? closeFov : 31,1,.002,8);
  const controls = new OrbitControls(camera,canvas);
  controls.enableDamping=true;
  controls.enablePan=false;
  controls.maxPolarAngle=Math.PI/2-.02;
  controls.minDistance=table ? .18 : .06;
  controls.maxDistance=table ? .9 : .28;
  function resize() {
    if (!element.clientWidth || !element.clientHeight) return;
    renderer.setSize(element.clientWidth,element.clientHeight,false);
    camera.aspect=element.clientWidth/element.clientHeight;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(element);
  resize();
  return { element, renderer, world, camera, controls };
}

let pinShapes;
function populatePins(pivot, events, selected) {
  const old = pivot.getObjectByName('DynamicPins');
  if (old) {
    old.removeFromParent();
    old.children.forEach(mesh=>mesh.dispose());
  }
  if (!events.length) return null;
  pinShapes ??= {
    stem:new T.CylinderGeometry(.00043,.00043,.00165,10), cap:new T.SphereGeometry(.00046,10,6),
    surface:new T.MeshStandardMaterial({color:0xffffff,metalness:.75,roughness:.28}),
  };
  const group=new T.Group();
  group.name='DynamicPins';
  const stems=new T.InstancedMesh(pinShapes.stem,pinShapes.surface,events.length);
  const caps=new T.InstancedMesh(pinShapes.cap,pinShapes.surface,events.length);
  const point=new T.Vector3(), normal=new T.Vector3(), quaternion=new T.Quaternion(), matrix=new T.Matrix4(), scale=new T.Vector3(1,1,1);
  const brass=new T.Color(0xb89b65), active=new T.Color(0x26bba1);
  for (const [i,event] of events.entries()) {
    const phi=rad(event.pinDeg);
    normal.set(0,Math.cos(phi),Math.sin(phi));
    quaternion.setFromUnitVectors(up,normal);
    point.copy(normal).multiplyScalar(.01565);
    point.x=event.xMm*.001;
    stems.setMatrixAt(i,matrix.compose(point,quaternion,scale));
    point.addScaledVector(normal,.00079);
    caps.setMatrixAt(i,matrix.compose(point,quaternion,scale));
    stems.setColorAt(i,event.id===selected ? active : brass);
    caps.setColorAt(i,event.id===selected ? active : brass);
  }
  stems.castShadow=caps.castShadow=true;
  group.add(stems,caps); pivot.add(group);
  return group;
}

function picking(view, objects, select) {
  const canvas=view.renderer.domElement, ray=new T.Raycaster(), p=new T.Vector2();
  let start;
  canvas.addEventListener('pointerdown',event=>{ start=[event.clientX,event.clientY]; });
  canvas.addEventListener('pointerup',event=>{
    if (!start || Math.hypot(event.clientX-start[0],event.clientY-start[1]) > 5) return;
    const bounds=canvas.getBoundingClientRect();
    p.set((event.clientX-bounds.left)/bounds.width*2-1,1-(event.clientY-bounds.top)/bounds.height*2);
    ray.setFromCamera(p,view.camera);
    const hit=ray.intersectObjects(objects().filter(Boolean),true)[0];
    if (hit) select(hit);
  });
}

function notePlanes(anchor) {
  return ['♩','♫','♪'].map((mark,index)=>{
    const c=document.createElement('canvas');
    c.width=c.height=192;
    const context=c.getContext('2d');
    context.textAlign='center';
    context.textBaseline='middle';
    context.font='bold 151px sans-serif';
    context.shadowColor='#ffffffcc';
    context.shadowBlur=17;
    context.fillStyle='white';
    context.fillText(mark,96,95);
    const mesh=new T.Mesh(new T.PlaneGeometry(.032,.036),new T.MeshBasicMaterial({
      map:new T.CanvasTexture(c), color:index===1 ? 0xe2adff : 0x82ffff, transparent:true, opacity:0,
      toneMapped:false, depthWrite:false, blending:T.AdditiveBlending,
    }));
    mesh.position.x=-.033+index*.038;
    if (index===1) mesh.scale.x=1.4;
    mesh.renderOrder=5;
    anchor.add(mesh);
    return mesh;
  });
}

class LiveBox {
  constructor(element, press) {
    Object.assign(this,studio(element,true));
    this.visualNotes=[];
    this.pressedAt=-1000;
    this.lidAngle=0;
    this.viewBlend=0;
    this.reset();
    const canvas=this.renderer.domElement;
    let pointer;
    canvas.addEventListener('pointerdown',event=>{ pointer=[event.clientX,event.clientY]; });
    canvas.addEventListener('pointermove',event=>{
      if (pointer && Math.hypot(event.clientX-pointer[0],event.clientY-pointer[1])>5) this.freeView=true;
    });
    for (const type of ['pointerup','pointercancel','lostpointercapture']) {
      canvas.addEventListener(type,()=>{ pointer=null; });
    }
    canvas.addEventListener('wheel',()=>{ this.freeView=true; },{passive:true});
    this.ready=getModel().then(asset=>{
      this.product=asset.clone(true);
      this.product.traverse(o=>{
        if (o.isMesh) {
          o.castShadow=!/glass|engraved/i.test(o.name);
          o.receiveShadow=true;
        }
      });
      this.world.add(this.product);
      const by=name=>this.product.getObjectByName(name);
      this.lid=by('LidPivot'); this.mount=by('DrumAssembly'); this.wheel=by('DrumPivot'); this.lever=by('WinderPivot');
      const sensor=by('OpticalImage');
      if (![this.lid,this.mount,this.wheel,this.lever,sensor].every(Boolean)) throw new Error('Model pivots missing');
      this.lidQ=this.lid.quaternion.clone();
      this.drumQ=this.wheel.quaternion.clone();
      this.leverQ=this.lever.quaternion.clone();
      this.mountHome=this.mount.position.clone();
      const demo=by('DemoPins');
      if (demo) demo.visible=false;
      this.tips=['AxleTipLeft','AxleTipRight'].map((name,i)=>{
        const tip=by(name);
        return tip ? {tip,x:tip.position.x,direction:i===0?1:-1} : null;
      }).filter(Boolean);
      this.tines=Array.from({length:18},(_,i)=>{
        const mesh=by('CombTooth_'+String(i+1).padStart(2,'0'));
        return mesh ? {mesh,y:mesh.position.y,last:-Infinity} : null;
      });
      this.notes=notePlanes(sensor);
      picking(this,()=>[this.lever,this.lid],hit=>{
        let part=hit.object;
        while (part && part!==this.lever && part!==this.lid) part=part.parent;
        if (part) press(part===this.lever?'wind':'lid');
      });
    });
  }
  reset() {
    this.freeView=false;
    this.frameCamera();
    this.controls.update();
  }
  frameCamera() {
    if (!this.freeView) {
      this.camera.position.lerpVectors(closeCamera,openCamera,this.viewBlend);
      this.controls.target.lerpVectors(closeTarget,openTarget,this.viewBlend);
    }
    this.camera.fov=T.MathUtils.lerp(closeFov,openFov,this.viewBlend);
    const shift=T.MathUtils.lerp(.0118,.0059,this.viewBlend);
    this.camera.setViewOffset(1600,900,0,1600*shift,1600,900);
  }
  setDrum(drum) {
    if (!this.wheel) return;
    this.mount.visible=Boolean(drum);
    populatePins(this.wheel,drum?.events??[]);
  }
  async replace(drum) {
    if (!this.mount) return;
    if (this.mount.visible) await this.lift(0,1);
    this.setDrum(drum);
    if (drum) await this.lift(1,0);
  }
  lift(from,to) {
    return new Promise(done=>{
      const start=performance.now();
      const travel=now=>{
        const f=Math.min(1,(now-start)/370);
        const h=T.MathUtils.lerp(from,to,f*f*(3-2*f));
        const retract=Math.min(1,h/.19);
        for (const {tip,x,direction} of this.tips) tip.position.x=x+direction*retract*.013;
        this.mount.position.copy(this.mountHome);
        this.mount.position.y+=Math.max(0,(h-.19)/.81)*.071;
        if (f<1) requestAnimationFrame(travel); else done();
      };
      requestAnimationFrame(travel);
    });
  }
  press() { this.pressedAt=performance.now(); }
  strike(event) {
    const now=performance.now(), tine=this.tines?.[event.tooth];
    if (tine) tine.last=now;
    this.visualNotes.push({ at:now, height:noteHeight(event) });
    if (this.visualNotes.length>3) this.visualNotes.shift();
  }
  draw(now,dt,{open,phase,playing,compare=false}) {
    if (!this.product || !this.lid || !this.element.clientWidth) return;
    const q=new T.Quaternion();
    this.lidAngle=T.MathUtils.damp(this.lidAngle,open?rad(92):0,13,dt);
    this.lid.quaternion.copy(this.lidQ).multiply(q.setFromAxisAngle(zAxis,this.lidAngle));
    this.wheel.quaternion.copy(this.drumQ).multiply(q.setFromAxisAngle(xAxis,phase));
    const down=T.MathUtils.clamp((now-this.pressedAt)/260,0,1);
    this.lever.quaternion.copy(this.leverQ).multiply(q.setFromAxisAngle(xAxis,rad(8)*Math.sin(down*Math.PI)));
    this.viewBlend=T.MathUtils.damp(this.viewBlend,open?1:0,12,dt);
    this.frameCamera();
    for(const tine of this.tines) {
      if(!tine) continue;
      const t=(now-tine.last)/1000;
      tine.mesh.position.y=tine.y+(t<.5?Math.sin(t*153)*Math.exp(-12*t)*.00042:0);
    }
    const width=Math.abs(Math.atan2(this.camera.position.x,this.camera.position.z+.088));
    const fade=T.MathUtils.clamp((1-width)/.23,0,1);
    this.notes.forEach((note,i)=>{
      const strike=this.visualNotes[i];
      const t=now-(strike?.at??-Infinity);
      note.position.y=[-.0004,-.0014,-.0034][i]+(compare ? 0 : .014*(strike?.height??0));
      note.material.opacity=fade*(!compare&&playing&&!open ? .94*Math.exp(-t/1700) : 0);
      note.visible=note.material.opacity>.01;
    });
    this.controls.update();
    this.renderer.render(this.world,this.camera);
  }
}

class FixedBox {
  constructor(element) {
    this.fixed=true;
    this.hasDrum=true;
    this.visualNotes=[];
    this.pressedAt=-1000;
    this.pose='closed';
    this.image=Object.assign(document.createElement('img'),{className:'preview-image',alt:'Blender 音樂盒模型渲染',src:files('model-closed.webp')});
    const projection=Object.assign(document.createElement('div'),{className:'preview-notes'});
    projection.setAttribute('aria-hidden','true');
    this.glyphs=['♩','♫','♪'].map(text=>Object.assign(document.createElement('span'),{textContent:text}));
    projection.append(...this.glyphs);
    element.replaceChildren(this.image,projection);
    this.ready=this.image.decode();
    for(const pose of ['open','press','empty','playing']) new Image().src=files('model-'+pose+'.webp');
  }
  setDrum(drum) { this.hasDrum=Boolean(drum); }
  async replace(drum) { this.setDrum(drum); }
  reset() {}
  press() { this.pressedAt=performance.now(); }
  strike(event) {
    this.visualNotes.push({ at:performance.now(), height:noteHeight(event) });
    if(this.visualNotes.length>3) this.visualNotes.shift();
  }
  draw(now,_dt,{open,playing,compare=false}) {
    const pose=open?(this.hasDrum?'open':'empty'):compare?'closed':now-this.pressedAt<240?'press':'closed';
    if(pose!==this.pose) { this.pose=pose; this.image.src=files('model-'+pose+'.webp'); }
    this.glyphs.forEach((glyph,i)=>{
      const strike=this.visualNotes[i];
      const time=now-(strike?.at??-Infinity);
      glyph.style.setProperty('--pitch-offset',(-6*(strike?.height??0))+'cqh');
      glyph.style.opacity=playing&&!open ? String(.95*Math.exp(-time/1700)) : '0';
    });
  }
}

export async function createBox(element,press) {
  try {
    const box=new LiveBox(element,press);
    await box.ready;
    return box;
  } catch {
    const box=new FixedBox(element);
    await box.ready;
    return box;
  }
}

class LiveDrum {
  constructor(element, select) {
    Object.assign(this,studio(element,false));
    this.camera.position.set(.067,.057,.127);
    this.controls.target.set(0,.018,0);
    this.controls.update();
    this.ready=getModel().then(asset=>{
      this.wheel=asset.getObjectByName('DrumPivot').clone(true);
      this.wheel.position.set(0,.016,0);
      const initial=this.wheel.getObjectByName('DemoPins');
      if (initial) initial.visible=false;
      this.world.add(this.wheel);
      picking(this,()=>[this.pins],hit=>{ if(hit.instanceId!==undefined) select(this.events[hit.instanceId]?.id); });
    });
  }
  refresh(events, selected) { this.events=events; this.pins=populatePins(this.wheel,events,selected); }
  draw() {
    if(!this.element.clientWidth) return;
    this.controls.update();
    this.renderer.render(this.world,this.camera);
  }
}

class ProjectedDrum {
  constructor(element,select) {
    this.canvas=document.createElement('canvas');
    element.replaceChildren(this.canvas);
    this.ctx=this.canvas.getContext('2d');
    this.roll=0;
    new ResizeObserver(()=>{ this.dirty=true; }).observe(element);
    this.canvas.addEventListener('pointerdown',e=>{
      this.drag={start:e.clientX,last:e.clientX};
      this.canvas.setPointerCapture(e.pointerId);
    });
    this.canvas.addEventListener('pointermove',e=>{
      if(!this.drag) return;
      this.roll+=(e.clientX-this.drag.last)*.017;
      this.drag.last=e.clientX;
      this.dirty=true;
    });
    this.canvas.addEventListener('pointerup',e=>{
      const start=this.drag?.start??e.clientX;
      this.drag=null;
      if(Math.abs(e.clientX-start)>5) return;
      const box=this.canvas.getBoundingClientRect();
      const pin=this.points?.findLast(p=>Math.hypot(p.x-e.clientX+box.left,p.y-e.clientY+box.top)<8);
      if(pin) select(pin.id);
    });
    this.canvas.addEventListener('pointercancel',()=>{this.drag=null;});
  }
  refresh(events,selected) { this.events=events; this.selected=selected; this.dirty=true; }
  draw() {
    if(!this.dirty || !this.canvas.clientWidth || !this.events) return;
    this.dirty=false;
    const w=this.canvas.clientWidth, h=this.canvas.clientHeight, ratio=Math.min(devicePixelRatio,2);
    this.canvas.width=w*ratio; this.canvas.height=h*ratio;
    const ctx=this.ctx, scale=Math.min(w/110,h/52);
    ctx.scale(ratio,ratio);
    const project=([x,y,z])=>{
      const depth=.46*x+.888*z;
      return [w/2+scale*(.888*x-.46*z),h*.50+scale*(.42*depth-.907*y),.907*depth+.42*y];
    };
    ctx.save();
    ctx.translate(w/2,h*.82);
    ctx.scale(1,.20);
    const area=ctx.createRadialGradient(0,0,0,0,0,scale*42);
    area.addColorStop(0,'#57534d44'); area.addColorStop(1,'#57534d00');
    ctx.fillStyle=area;
    ctx.fillRect(-w,-h,2*w,2*h);
    ctx.restore();
    const faces=[];
    function tube(min,max,radius,metal) {
      const ring=(x,i)=>[x,radius*Math.cos(i*Math.PI/24),radius*Math.sin(i*Math.PI/24)];
      for (const x of [min,max]) faces.push({ color:metal?'#b5b5af':'#424348',points:Array.from({length:48},(_,i)=>ring(x,i)) });
      for(let i=0;i<48;i++){
        const gloss=Math.max(0,Math.cos((i+.5)*Math.PI/24-.2))**2;
        const l=Math.round(metal?81+gloss*115:37+gloss*65);
        faces.push({color:'rgb('+l+','+l+','+(l+2)+')',
          points:[ring(min,i),ring(min,i+1),ring(max,i+1),ring(max,i)]});
      }
    }
    tube(-35,35,3.4,true); tube(-30,30,15,false);
    const surfaces=faces.map(face=>{
      const points=face.points.map(project);
      return {...face,points,depth:points.reduce((sum,p)=>sum+p[2],0)/points.length};
    }).sort((a,b)=>a.depth-b.depth);
    for(const face of surfaces) {
      ctx.beginPath(); face.points.forEach(([x,y],i)=> i ? ctx.lineTo(x,y) : ctx.moveTo(x,y)); ctx.closePath();
      ctx.fillStyle=face.color; ctx.fill();
      ctx.strokeStyle=face.color; ctx.lineWidth=.8; ctx.stroke();
    }
    this.points=[];
    for (const event of this.events) {
      const a=rad(event.pinDeg)+this.roll, ny=Math.cos(a), nz=Math.sin(a);
      if(.42*ny+.806*nz<0) continue;
      const root=project([event.xMm,15*ny,15*nz]);
      const [x,y,depth]=project([event.xMm,16.7*ny,16.7*nz]);
      this.points.push({id:event.id,x,y,depth,root});
    }
    this.points.sort((a,b)=>a.depth-b.depth);
    for(const {id,x,y,root} of this.points){
      const active=id===this.selected;
      ctx.lineWidth=active?3:1.8; ctx.strokeStyle=active?'#1c9b85':'#a18353';
      ctx.beginPath(); ctx.moveTo(root[0],root[1]); ctx.lineTo(x,y); ctx.stroke();
      ctx.fillStyle=active?'#c2fff0':'#e4d2a0';
      ctx.beginPath(); ctx.arc(x,y,active?3.2:2,0,Math.PI*2);ctx.fill();
    }
  }
}

export async function createDrumView(element,select) {
  try { const view=new LiveDrum(element,select); await view.ready; return view; }
  catch { return new ProjectedDrum(element,select); }
}
