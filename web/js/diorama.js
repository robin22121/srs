// <forest-diorama> — 영어 숲 3D 디오라마 (three.js).
// 속성: variant(clay|lowpoly|mini) theme(light|dark) items(JSON) pick(단어 id) zone(-1|0|1|2)
//       interactive(false면 입력 무시) autorotate(true면 천천히 회전) zoom(배율)
// 나무를 탭하면 'itempick' 이벤트(detail.id, 빈 곳이면 null)를 올려 보낸다.
import * as T from 'three';

const SIGN = [0xF7C6A3, 0xF4DC92, 0xBDC7F4], FLOWER = [0xF7B8C8, 0xFFE08A, 0xC8B8F5, 0xFFFFFF];
const PAL = {
  clay:    {top:0xB9E2BF, side:0xEED3AE, side2:0xE2BE95, path:0xF7EBD6, trunk:0xCFA27F, leaf:[0x8ED6A6,0xA6DFAF,0x79C796], seed:0xDDB08A, mound:0xD9BE9C, wither:0xD2C0A2, rock:0xEDE6DA, water:0xA9D9F2, sign:SIGN, flower:FLOWER},
  lowpoly: {top:0x9BD48A, side:0xE0B883, side2:0xBF9260, path:0xF1E0BC, trunk:0xA8774E, leaf:[0x5FBF72,0x7ACB6A,0x4FAE6B], seed:0xC4925E, mound:0xB98E62, wither:0xC2AA80, rock:0xCDD1D6, water:0x7CC4E8, sign:SIGN, flower:FLOWER},
  mini:    {top:0x7FA65A, side:0x8A6A48, side2:0x5E4630, path:0xCDB892, trunk:0x6E4E34, leaf:[0x4E7F3A,0x5F9142,0x3F6E35], seed:0x8B6A45, mound:0x7A5C3E, wither:0xA08B62, rock:0xA9A49A, water:0x557F96, sign:[0xC9906A,0xCDB46A,0x8E9AC0], flower:[0xE8A0A8,0xF0D070,0xB0A0D8,0xF4F0E6], plinth:0x3E3026}
};
const DEFAULT_ITEMS = [
  {id:'abandon',zone:0,stage:'sprout',due:true},{id:'vivid',zone:0,stage:'sapling',due:true},{id:'accept',zone:0,stage:'tree'},{id:'wander',zone:0,stage:'sapling'},
  {id:'reluctant',zone:1,stage:'seed',wither:true,due:true},{id:'consume',zone:1,stage:'seed',due:true},{id:'ancient',zone:1,stage:'sapling'},{id:'gather',zone:1,stage:'tree'},
  {id:'inevitable',zone:2,stage:'sprout',due:true},{id:'fragile',zone:2,stage:'sprout'},{id:'shelter',zone:2,stage:'seed'}
];
// 숲길: t(0~1)를 따라 굽이치는 곡선과 그 법선
const P = t => ({x:-3.4 + 6.8*t, z:1.5*Math.sin(t*Math.PI*2) + 0.2});
const N = t => { const dx = 6.8, dz = 1.5*2*Math.PI*Math.cos(t*Math.PI*2), l = Math.hypot(dx,dz); return {x:-dz/l, z:dx/l}; };
const hash = s => { let h = 7; for (const ch of s) h = (h*31 + ch.charCodeAt(0)) >>> 0; return h; };
const rng = seed => { let s = seed % 2147483647 || 1; return () => (s = s*16807 % 2147483647, (s-1)/2147483646); };

class ForestDiorama extends HTMLElement {
  static get observedAttributes(){ return ['variant','theme','items','pick']; }
  connectedCallback(){
    Object.assign(this.style, {display:'block', position:'relative', width:'100%', height:'100%', touchAction:'none', userSelect:'none', cursor:'grab'});
    if (this.r) return;
    this._init();
  }
  disconnectedCallback(){
    cancelAnimationFrame(this._raf); if (this._ro) this._ro.disconnect();
    if (this.r){ this.r.dispose(); this.r.forceContextLoss && this.r.forceContextLoss(); this.r.domElement.remove(); this.r = null; }
    if (this._tilt){ this._tilt.remove(); this._tilt = null; }
  }
  attributeChangedCallback(){ if (this.r) this._build(); }
  _init(){
    const r = this.r = new T.WebGLRenderer({antialias:true, alpha:true});
    r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    r.shadowMap.enabled = true; r.shadowMap.type = T.PCFSoftShadowMap;
    r.outputColorSpace = T.SRGBColorSpace;
    Object.assign(r.domElement.style, {position:'absolute', inset:'0', width:'100%', height:'100%', display:'block'});
    this.appendChild(r.domElement);
    this.scene = new T.Scene();
    this.cam = new T.OrthographicCamera(-1,1,1,-1,0.1,100);
    this.cam.position.set(10,8.5,10); this.cam.lookAt(0,0.3,0);
    this.pivot = new T.Group(); this.scene.add(this.pivot);
    this.yaw = this.tyaw = -0.35; this.zoomV = 1; this._fz = 1;
    this._ray = new T.Raycaster(); this._ptr = {};
    if (!this._bound){ this._bindInput(); this._bound = true; }
    this._ro = new ResizeObserver(() => this._resize()); this._ro.observe(this);
    this._resize(); this._build();
    const loop = t => { this._raf = requestAnimationFrame(loop); this._tick(t/1000); };
    this._raf = requestAnimationFrame(loop);
  }
  _resize(){
    if (!this.r) return;
    const w = this.clientWidth || 300, h = this.clientHeight || 300;
    this.r.setSize(w,h,false); this._aspect = w/h; this._applyCam();
  }
  _applyCam(){
    const a = this._aspect || 1, fitH = Math.max(4.4, 5.9/a);
    const z = this.zoomV * this._fz * (parseFloat(this.getAttribute('zoom')) || 1), h = fitH/z, c = this.cam;
    c.left = -h*a; c.right = h*a; c.top = h; c.bottom = -h; c.updateProjectionMatrix();
  }
  _interactive(){ return this.getAttribute('interactive') !== 'false'; }
  _bindInput(){
    const clamp = v => Math.min(2.6, Math.max(0.7, v));
    this.addEventListener('pointerdown', e => {
      if (!this._interactive() || !this.r) return;
      this.setPointerCapture && this.setPointerCapture(e.pointerId);
      this._ptr[e.pointerId] = {x:e.clientX, y:e.clientY}; this._moved = 0; this._drag = true; this.style.cursor = 'grabbing';
    });
    this.addEventListener('pointermove', e => {
      const p = this._ptr[e.pointerId]; if (!p) return;
      const ids = Object.keys(this._ptr);
      if (ids.length === 2){
        const [a,b] = ids.map(i => this._ptr[i]); const d0 = Math.hypot(a.x-b.x, a.y-b.y);
        p.x = e.clientX; p.y = e.clientY; const d1 = Math.hypot(a.x-b.x, a.y-b.y);
        if (d0 > 0){ this.zoomV = clamp(this.zoomV*d1/d0); this._applyCam(); } this._moved += 20; return;
      }
      const dx = e.clientX - p.x; p.x = e.clientX; p.y = e.clientY;
      this.tyaw += dx*0.012; this._moved += Math.abs(dx);
    });
    const up = e => {
      if (!this._ptr[e.pointerId]) return; delete this._ptr[e.pointerId];
      if (!Object.keys(this._ptr).length){ this._drag = false; this.style.cursor = 'grab'; }
      if (this._moved < 6) this._pick(e);
    };
    this.addEventListener('pointerup', up);
    this.addEventListener('pointercancel', e => { delete this._ptr[e.pointerId]; this._drag = false; });
    this.addEventListener('wheel', e => {
      if (!this._interactive() || !this.r) return; e.preventDefault();
      this.zoomV = clamp(this.zoomV*(e.deltaY < 0 ? 1.08 : 0.93)); this._applyCam();
    }, {passive:false});
  }
  _pick(e){
    const rect = this.getBoundingClientRect();
    const v = new T.Vector2(((e.clientX-rect.left)/rect.width)*2-1, -((e.clientY-rect.top)/rect.height)*2+1);
    this._ray.setFromCamera(v, this.cam);
    const hits = this._ray.intersectObjects(this._pickables || [], true);
    let id = null;
    for (const h of hits){ let o = h.object; while (o && !o.userData.id) o = o.parent; if (o){ id = o.userData.id; break; } }
    this.dispatchEvent(new CustomEvent('itempick', {detail:{id}, bubbles:true, composed:true}));
  }
  _tick(t){
    if (this.getAttribute('autorotate') === 'true' && !this._drag) this.tyaw += 0.0025;
    this.yaw += (this.tyaw - this.yaw)*0.12;
    this.pivot.rotation.y = this.yaw;
    // zone이 정해지면 그 구역 표지판 쪽으로 화면을 옮기고 1.5배 당긴다
    const f = parseInt(this.getAttribute('zone'), 10);
    let px = 0, pz = 0, zt = 1;
    if (!isNaN(f) && f >= 0 && this._zoneC && this._zoneC[f]){
      const c = this._zoneC[f], cs = Math.cos(this.yaw), sn = Math.sin(this.yaw);
      px = -(c.x*cs + c.z*sn); pz = -(-c.x*sn + c.z*cs); zt = 1.5;
    }
    this.pivot.position.x += (px - this.pivot.position.x)*0.08;
    this.pivot.position.z += (pz - this.pivot.position.z)*0.08;
    const nz = this._fz + (zt - this._fz)*0.08;
    if (Math.abs(nz - this._fz) > 1e-4){ this._fz = nz; this._applyCam(); }
    for (const s of this._sparks || []){
      const k = 0.5 + 0.5*Math.sin(t*3 + s.p);
      s.mesh.position.y = s.y + Math.sin(t*2.2 + s.p)*0.1;
      s.mesh.rotation.y = t*1.5 + s.p; s.mesh.scale.setScalar(0.75 + 0.4*k);
      s.leaf.forEach(m => m.emissiveIntensity = 0.1 + 0.3*k);
    }
    if (this._sel) this._sel.scale.setScalar(1 + 0.06*Math.sin(t*4));
    this.r.render(this.scene, this.cam);
  }
  _disposeTree(root){
    root.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose());
    });
  }
  _build(){
    const vAttr = this.getAttribute('variant'), v = PAL[vAttr] ? vAttr : 'clay', C = PAL[v];
    const dark = this.getAttribute('theme') === 'dark', low = v === 'lowpoly', mini = v === 'mini';
    let items; try { items = JSON.parse(this.getAttribute('items') || 'null'); } catch(e){ items = null; }
    if (!Array.isArray(items) || !items.length) items = DEFAULT_ITEMS;
    const pick = this.getAttribute('pick');
    while (this.pivot.children.length){ const o = this.pivot.children[0]; this.pivot.remove(o); this._disposeTree(o); }
    if (this._lights) this.scene.remove(this._lights);
    const L = this._lights = new T.Group(); this.scene.add(L);
    L.add(new T.HemisphereLight(dark ? 0x8C9BD6 : 0xFFFFFF, dark ? 0x2A2838 : 0xD9CBB5, dark ? 0.6 : (mini ? 0.85 : 1.05)));
    const d = new T.DirectionalLight(dark ? 0xB8C4FF : (mini ? 0xFFE6C4 : 0xFFF1DE), dark ? 0.95 : (mini ? 1.8 : 1.45));
    d.position.set(5,11,6); d.castShadow = true; d.shadow.mapSize.set(1024,1024);
    Object.assign(d.shadow.camera, {left:-8, right:8, top:8, bottom:-8, near:1, far:30});
    d.shadow.bias = -0.0008; L.add(d);

    const mat = (c,o) => new T.MeshStandardMaterial(Object.assign({color:c, roughness:mini ? 0.82 : 0.95, metalness:0, flatShading:low}, o || {}));
    const add = (geo,m,x,y,z,parent) => { const me = new T.Mesh(geo,m); me.position.set(x,y,z); me.castShadow = true; me.receiveShadow = true; (parent || this.pivot).add(me); return me; };
    const sphere = r => low ? new T.IcosahedronGeometry(r,0) : new T.SphereGeometry(r, mini ? 18 : 28, mini ? 12 : 18);
    const seg = low ? 6 : (mini ? 14 : 24);
    const R = rng(hash(v + 'forest'));

    // 받침: 클레이는 둥근 섬, 로우폴리는 칠각 섬, 미니어처는 나무 받침 위 네모 판
    if (mini){
      add(new T.BoxGeometry(10.4,0.5,10.4), mat(C.plinth,{roughness:0.45}), 0,-1.55,0);
      add(new T.BoxGeometry(9.6,1.2,9.6), mat(C.side), 0,-0.7,0);
      add(new T.BoxGeometry(9.6,0.3,9.6), mat(C.top), 0,0,0);
    } else if (low){
      add(new T.CylinderGeometry(5.3,4.1,1.6,7), mat(C.side), 0,-0.9,0);
      add(new T.CylinderGeometry(5.4,5.3,0.3,7), mat(C.top), 0,0,0);
    } else {
      add(new T.CylinderGeometry(5,4.7,1.3,64), mat(C.side), 0,-0.8,0);
      add(new T.CylinderGeometry(4.6,4.1,0.6,64), mat(C.side2), 0,-1.6,0);
      add(new T.CylinderGeometry(5,5,0.32,64), mat(C.top), 0,0,0);
      add(new T.TorusGeometry(5,0.16,14,72), mat(C.top), 0,0,0).rotation.x = Math.PI/2;
    }
    const gy = 0.16;

    const stoneG = new T.CylinderGeometry(0.2,0.23,0.08, low ? 5 : (mini ? 9 : 20)), stoneM = mat(C.path);
    const pathPts = [];
    for (let i = 0; i <= 28; i++){ const p = P(i/28); pathPts.push(p); add(stoneG, stoneM, p.x+(R()-0.5)*0.12, gy+0.02, p.z+(R()-0.5)*0.12).rotation.y = R()*3; }
    this._zoneC = [P(1/6), P(0.5), P(5/6)];

    const pond = {x:-1.5, z:-2.9};
    add(new T.CylinderGeometry(1.05,1.05,0.06, low ? 7 : 40), mat(C.water,{roughness:0.15, metalness:0.05}), pond.x, gy, pond.z);
    for (let i = 0; i < 9; i++){ const a = i/9*Math.PI*2; const m = add(sphere(0.16), mat(C.rock), pond.x+Math.cos(a)*1.15, gy+0.04, pond.z+Math.sin(a)*1.15); m.scale.set(1,0.55,1); }
    const bushes = [[3.4,2.6],[-3.6,-1.9],[2.6,-3.4],[-2.9,2.9],[0.6,3.6]];
    bushes.forEach(([x,z],i) => {
      const lm = mat(C.leaf[i%3]);
      add(sphere(0.38), lm, x, gy+0.25, z); add(sphere(0.28), lm, x+0.32, gy+0.16, z+0.12); add(sphere(0.24), lm, x-0.25, gy+0.14, z-0.18);
    });
    [[3.9,-1.2],[-0.8,-4.0],[-4.0,0.9]].forEach(([x,z]) => {
      const m = add(low ? new T.DodecahedronGeometry(0.32,0) : sphere(0.32), mat(C.rock), x, gy+0.12, z); m.scale.set(1.2,0.7,1);
    });

    // 구역마다 표지판 하나, 단어는 숲길 양옆에 번갈아 심는다
    const byZone = [[],[],[]]; items.forEach(it => (byZone[it.zone] || byZone[0]).push(it));
    const placed = [];
    this._pickables = []; this._sparks = []; this._sel = null;
    byZone.forEach((list, z) => {
      const st = z/3 + 0.03, sp = P(st), sn = N(st);
      const sx = sp.x + sn.x*0.75, sz = sp.z + sn.z*0.75;
      add(new T.CylinderGeometry(0.05,0.05,0.8,seg), mat(C.trunk), sx, gy+0.4, sz);
      add(new T.BoxGeometry(0.55,0.32,0.07), mat(C.sign[z]), sx, gy+0.72, sz).rotation.y = 0.6;
      list.forEach((it, k) => {
        const t = (z + (k+0.5)/list.length)/3, p = P(t), n = N(t), side = k%2 ? 1 : -1, off = 1.0 + (k%3)*0.16;
        const x = p.x + n.x*off*side, zz = p.z + n.z*off*side;
        placed.push({x, z:zz});
        const g = new T.Group(); g.userData.id = it.id; g.position.set(x, gy, zz); this.pivot.add(g); this._pickables.push(g);
        this._plant(g, it, {C, low, mini, dark, mat, add, sphere, seg});
        if (pick && pick === it.id){
          const ring = add(new T.TorusGeometry(0.55,0.045,10,48), new T.MeshBasicMaterial({color:0x3FB98A}), 0, 0.04, 0, g);
          ring.rotation.x = Math.PI/2; ring.castShadow = false; this._sel = ring;
        }
      });
    });

    const fr = rng(hash(v + 'flowers'));
    for (let i = 0, made = 0; i < 160 && made < 34; i++){
      const a = fr()*Math.PI*2, rr = Math.sqrt(fr())*4.3, x = Math.cos(a)*rr, z = Math.sin(a)*rr;
      const near = (pts, dmin) => pts.some(q => Math.hypot(q.x-x, q.z-z) < dmin);
      if (near(pathPts,0.5) || near(placed,0.6) || Math.hypot(x-pond.x, z-pond.z) < 1.4 || bushes.some(([bx,bz]) => Math.hypot(bx-x,bz-z) < 0.7)) continue;
      add(sphere(0.07), mat(C.flower[made%C.flower.length]), x, gy+0.07, z); made++;
    }

    // 미니어처: 위아래를 흐리게 하는 틸트시프트
    if (mini && !this._tilt){
      const o = document.createElement('div');
      const mask = 'linear-gradient(#000 0%, transparent 30%, transparent 70%, #000 100%)';
      Object.assign(o.style, {position:'absolute', inset:'0', pointerEvents:'none', backdropFilter:'blur(2.5px)', webkitBackdropFilter:'blur(2.5px)', maskImage:mask, webkitMaskImage:mask});
      this.appendChild(o); this._tilt = o;
    } else if (!mini && this._tilt){ this._tilt.remove(); this._tilt = null; }
  }
  // 단계: seed(씨앗) → sprout(새싹) → sapling(어린나무) → tree(큰 나무). wither면 시든 색, due면 반짝임.
  _plant(g, it, k){
    const {C, low, mini, dark, mat, add, sphere, seg} = k;
    const h = hash(it.id), st = it.stage || 'seed', w = !!it.wither;
    const lm = mat(w ? C.wither : C.leaf[h%3]);
    if (it.due){ lm.emissive = new T.Color(dark ? 0xFFE3A0 : 0xFFF0C0); lm.emissiveIntensity = 0.2; }
    const tm = mat(w ? 0xA89478 : C.trunk);
    add(sphere(0.3), mat(C.mound), 0, 0, 0, g).scale.set(1, 0.3, 1);
    let top = 0.3;
    if (st === 'seed'){
      add(sphere(0.11), w ? mat(C.wither) : mat(C.seed), 0, 0.12, 0, g).scale.set(1, 0.8, 1);
      if (!w) add(sphere(0.06), lm, 0.04, 0.23, 0, g).scale.set(1.4, 0.5, 0.8);
      top = 0.4;
    } else if (st === 'sprout'){
      add(new T.CylinderGeometry(0.025,0.035,0.32,seg), lm, 0, 0.18, 0, g);
      [-1,1].forEach(s => { const m = add(sphere(0.12), lm, s*0.11, w ? 0.26 : 0.34, 0, g); m.scale.set(1.5,0.45,0.8); m.rotation.z = s*(w ? -1.1 : 0.45); });
      top = 0.6;
    } else {
      const sc = st === 'sapling' ? 0.64 : 1, th = 0.7*sc;
      add(new T.CylinderGeometry(0.08*sc, 0.13*sc, th, seg), tm, 0, th/2, 0, g);
      const cg = new T.Group(); cg.position.y = th; g.add(cg);
      const S = (r,x,y,z,m) => add(sphere(r*sc), m || lm, x*sc, y*sc, z*sc, cg);
      if (low){
        if (h%2){ add(new T.ConeGeometry(0.62*sc,0.95*sc,6), lm, 0, 0.38*sc, 0, cg); add(new T.ConeGeometry(0.46*sc,0.78*sc,6), lm, 0, 0.85*sc, 0, cg); }
        else { S(0.6,0,0.45,0); S(0.34,0.3,0.85,0.05); }
      } else if (mini){
        if (h%2){
          const dm = mat(w ? C.wither : 0x3B5E2E); if (it.due){ dm.emissive = lm.emissive; dm.emissiveIntensity = 0.2; }
          add(new T.ConeGeometry(0.56*sc,1.0*sc,12), dm, 0, 0.4*sc, 0, cg); add(new T.ConeGeometry(0.43*sc,0.8*sc,12), dm, 0, 0.85*sc, 0, cg); add(new T.ConeGeometry(0.28*sc,0.6*sc,12), dm, 0, 1.2*sc, 0, cg);
          lm._extra = dm;
        } else { S(0.42,0,0.4,0); S(0.33,0.3,0.25,0.12); S(0.34,-0.28,0.3,-0.1); S(0.3,0.05,0.75,-0.05); S(0.26,-0.1,0.55,0.3); }
      } else { S(0.5,0,0.42,0); S(0.36,0.3,0.22,0.1); S(0.38,-0.28,0.25,-0.12); S(0.32,0,0.78,0); }
      if (w){ cg.rotation.z = 0.22; cg.scale.setScalar(0.85); }
      top = th + 1.25*sc;
    }
    if (it.due){
      const s = add(new T.OctahedronGeometry(0.12), new T.MeshBasicMaterial({color:0xFFD66B}), 0, top + 0.25, 0, g);
      s.castShadow = false;
      this._sparks.push({mesh:s, y:top + 0.25, p:h%7, leaf:lm._extra ? [lm, lm._extra] : [lm]});
    }
    // 작은 씨앗도 잘 집히도록 보이지 않는 원기둥을 덧씌운다
    const hh = Math.max(0.8, top+0.2);
    const hit = add(new T.CylinderGeometry(0.55,0.55,hh,8), new T.MeshBasicMaterial({transparent:true, opacity:0, depthWrite:false}), 0, hh/2, 0, g);
    hit.castShadow = false; hit.receiveShadow = false;
  }
}

if (!customElements.get('forest-diorama')) customElements.define('forest-diorama', ForestDiorama);
