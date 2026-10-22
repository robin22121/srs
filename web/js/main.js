// 암기 궁전 1차 시안 — 라이트·다크 폰 두 대와 3D 화풍 비교.
// 주소 뒤에 ?app 을 붙이면 폰 한 대만 화면에 맞춰 띄운다(?app&dark 로 다크).
import { render } from 'preact';
import { useState, useEffect } from 'preact/hooks';
import { html } from './html.js';
import { MemoryPalaceApp } from './app.js';
import { BOXDEF, stackH } from './data.js';

const TWEAKS = {
  startScreen:{label:'시작 화면', options:[['home','홈'],['study','학습'],['complete','세션 완료'],['place','기억의 장소']], def:'home'},
  placeStyle:{label:'숲 화풍', options:[['clay','클레이'],['lowpoly','로우폴리'],['mini','미니어처']], def:'clay'},
  quickMode:{label:'빠른 애니메이션', bool:true, def:false}
};

const qs = new URLSearchParams(location.search);

function readTweaks(){
  const t = {};
  for (const [k, d] of Object.entries(TWEAKS)){
    const raw = qs.get(k);
    if (d.bool) t[k] = raw === null ? d.def : raw === '1' || raw === 'true';
    else t[k] = d.options.some(o => o[0] === raw) ? raw : d.def;
  }
  return t;
}

function writeTweaks(t){
  const p = new URLSearchParams(location.search);
  for (const [k, d] of Object.entries(TWEAKS)){
    const val = d.bool ? (t[k] ? '1' : '') : t[k];
    if (val === (d.bool ? (d.def ? '1' : '') : d.def)) p.delete(k); else p.set(k, val);
  }
  const s = p.toString();
  history.replaceState(null, '', s ? `?${s}` : location.pathname);
}

// 시안의 비교 카드 아래 상자 미리보기(화풍별 색)
const CMP_BOXES = [
  {c:'#F7C6A3', hi:'#FCE3D0', lo:'#E3A47C', mc:'#D9A27E', mlo:'#A97352', k:18},
  {c:'#F4DC92', hi:'#FBEFC6', lo:'#DDBE66', mc:'#D7BE76', mlo:'#A68D45', k:42},
  {c:'#A9DFC3', hi:'#D6F1E3', lo:'#7FC5A2', mc:'#8DB89C', mlo:'#5E8A6E', k:67},
  {c:'#BDC7F4', hi:'#E0E5FB', lo:'#95A2E0', mc:'#9EA7CC', mlo:'#6E7798', k:120}
].map((b, i) => ({...b, n:BOXDEF[i].n, name:BOXDEF[i].name, stackH:stackH(b.k)}));

const STYLES = [
  {key:'clay', letter:'A', title:'클레이', desc:'둥근 덩어리와 무광 파스텔, 넓고 부드러운 그림자. 가장 말랑하고 친근해요.', sky:'linear-gradient(180deg,#E4F1E7,#F5F3EE)'},
  {key:'lowpoly', letter:'B', title:'로우폴리', desc:'각진 면과 면마다 다른 명암, 조금 더 선명한 색. 가볍고 저사양 기기에 유리해요.', sky:'linear-gradient(180deg,#DDEFF6,#F5F3EE)'},
  {key:'mini', letter:'C', title:'미니어처', desc:'나무 받침 위 실제에 가까운 색과 질감, 위아래가 흐린 틸트시프트. 가장 차분하고 어른스러워요.', sky:'linear-gradient(180deg,#E9E4DA,#F2EEE6)'}
];

function boxStyle(kind, b){
  if (kind === 'lowpoly') return {
    stack:{background:'repeating-linear-gradient(0deg,#fff 0 3px,#D9D2C2 3px 4px)'},
    body:{borderRadius:'4px', background:`linear-gradient(118deg,${b.hi} 0 34%,${b.c} 34% 68%,${b.lo} 68%)`, boxShadow:'0 6px 0 rgba(0,0,0,.09), 0 12px 14px rgba(80,64,40,.12)'}
  };
  if (kind === 'mini') return {
    stack:{borderRadius:'1px', background:'repeating-linear-gradient(0deg,#F6F1E6 0 3px,#C9BFAE 3px 4px)', boxShadow:'0 0 0 1px rgba(0,0,0,.08)'},
    body:{borderRadius:'4px', background:`repeating-linear-gradient(180deg,${b.mc} 0 10px,${b.mlo} 10px 11px)`, boxShadow:`inset 0 0 0 3px ${b.mlo}, 0 2px 2px rgba(0,0,0,.25), 0 10px 14px rgba(40,30,20,.18)`, color:'rgba(30,22,14,.55)'}
  };
  return {
    stack:{borderRadius:'4px 4px 2px 2px', background:'repeating-linear-gradient(0deg,#fff 0 3px,#E0D9CB 3px 4px)'},
    body:{borderRadius:'14px 14px 20px 20px', background:`radial-gradient(120% 100% at 30% 15%,${b.hi} 0%,${b.c} 55%,${b.lo} 100%)`, boxShadow:'inset 0 -5px 9px rgba(0,0,0,.08), inset 0 4px 6px rgba(255,255,255,.5), 0 10px 16px rgba(80,64,40,.14)'}
  };
}

const Phone = ({label, dark, t}) => html`
  <div class="phone-col">
    <div class="phone-label">${label}</div>
    <div class="phone">
      <div class=${`phone-screen${dark ? ' is-dark' : ''}`}>
        <${MemoryPalaceApp} dark=${dark} startScreen=${t.startScreen} placeStyle=${t.placeStyle} quickMode=${t.quickMode} />
        <div class="phone-island"></div>
      </div>
    </div>
  </div>`;

const StyleCard = ({s}) => html`
  <div class="cmp-card">
    <div class="cmp-stage" style=${{background:s.sky}}>
      <forest-diorama variant=${s.key} theme="light"></forest-diorama>
    </div>
    <div class="cmp-body">
      <div class="cmp-title"><span class="cmp-letter">${s.letter}</span><span>${s.title}</span></div>
      <div class="cmp-desc">${s.desc}</div>
      <div class="cmp-boxes">
        ${CMP_BOXES.map(b => {
          const st = boxStyle(s.key, b);
          return html`
            <div class="cmp-box">
              <div class="cmp-box-art">
                <div class="cmp-box-stack" style=${{...st.stack, height:`${b.stackH}px`}}></div>
                <div class="cmp-box-body" style=${st.body}>${b.n}</div>
                ${s.key === 'lowpoly' && html`<div class="cmp-box-lip" style=${{background:b.lo}}></div>`}
              </div>
              <div class="cmp-box-name">${b.name}</div>
            </div>`;
        })}
      </div>
    </div>
  </div>`;

function TweaksPanel({t, set}){
  const [open, setOpen] = useState(false);
  return html`
    <div class=${`tweaks${open ? ' is-open' : ''}`}>
      <button class="tweaks-toggle" onClick=${() => setOpen(!open)} aria-expanded=${open}>Tweaks</button>
      ${open && html`
        <div class="tweaks-body">
          ${Object.entries(TWEAKS).map(([k, d]) => d.bool
            ? html`<label class="tweak tweak-bool"><input type="checkbox" checked=${t[k]} onChange=${e => set({...t, [k]:e.currentTarget.checked})} /><span>${d.label}</span></label>`
            : html`
              <div class="tweak">
                <div class="tweak-label">${d.label}</div>
                <div class="tweak-seg">
                  ${d.options.map(([val, lab]) => html`<button class=${t[k] === val ? 'on' : ''} onClick=${() => set({...t, [k]:val})}>${lab}</button>`)}
                </div>
              </div>`)}
        </div>`}
    </div>`;
}

function Showcase(){
  const [t, setT] = useState(readTweaks);
  const set = next => { setT(next); writeTweaks(next); };
  return html`
    <main class="page">
      <header class="page-head">
        <div class="kicker">암기 궁전 · 1차 시안 (폰)</div>
        <h1>폰 프로토타입</h1>
        <p>홈 → 학습 카드(앞·힌트·뒤) → 스와이프 평가 → 세션 완료 → 기억의 장소 → 아이템 상세. 카드는 탭하면 뒤집히고, 위로 밀면 힌트, 좌우로 밀면 평가돼요. 라이트와 다크는 따로 움직여요.</p>
      </header>

      <section class="phones">
        <${Phone} label="라이트" dark=${false} t=${t} />
        <${Phone} label="다크" dark=${true} t=${t} />
      </section>

      <section class="cmp">
        <div class="cmp-head">
          <h2>3D 화풍 비교</h2>
          <p>같은 영어 숲과 네 상자를 세 가지 화풍으로 그렸어요. 숲은 끌어서 돌리고 휠로 확대해요. 프로토타입 숲 화풍은 Tweaks에서 바꿀 수 있어요.</p>
        </div>
        <div class="cmp-grid">${STYLES.map(s => html`<${StyleCard} s=${s} />`)}</div>
      </section>

      <${TweaksPanel} t=${t} set=${set} />
    </main>`;
}

// ?app — 390×844 화면을 창 크기에 맞춰 키우거나 줄인다
function Standalone(){
  const t = readTweaks();
  const dark = qs.has('dark') ? qs.get('dark') !== '0' : matchMedia('(prefers-color-scheme: dark)').matches;
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const fit = () => setScale(Math.min(innerWidth / 390, innerHeight / 844));
    fit(); addEventListener('resize', fit);
    return () => removeEventListener('resize', fit);
  }, []);
  document.body.classList.add('standalone', dark ? 'is-dark' : 'is-light');
  return html`
    <div class="solo">
      <div class="solo-stage" style=${{transform:`scale(${scale})`}}>
        <${MemoryPalaceApp} dark=${dark} startScreen=${t.startScreen} placeStyle=${t.placeStyle} quickMode=${t.quickMode} />
      </div>
    </div>`;
}

render(qs.has('app') ? html`<${Standalone} />` : html`<${Showcase} />`, document.getElementById('root'));
