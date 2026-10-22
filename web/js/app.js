// MemoryPalaceApp — 390×844 폰 화면 하나.
// 홈 → 학습 카드(앞·힌트·뒤) → 스와이프 평가 → 세션 완료 → 기억의 장소 → 아이템 상세
import { Component } from 'preact';
import { html } from './html.js';
import './diorama.js';
import { GMAX, BOXDEF, BOXX, STAGE, STAGE_KO, GROW_KO, WORDS, EXTRA, ZONES, THEMES, fresh, applyRate, boxColors, stackH } from './data.js';

const SCREENS = ['home', 'study', 'complete', 'place'];
const SPRING = 'cubic-bezier(.34,1.56,.64,1)';

function wordView(c, box){
  if (!c) return null;
  const w = WORDS[c.id] || {}, ex = w.ex || [];
  return {...w, id:c.id, exPre:ex[0], exWord:ex[1], exPost:ex[2], boxName:BOXDEF[c.box-1].name, boxC:box(c.box-1).c};
}

const StatusBar = () => html`
  <div class="mp-status">
    <span>9:41</span>
    <div class="mp-status-icons"><div class="mp-signal"></div><div class="mp-battery"><div></div></div></div>
  </div>`;

const SpeakerIcon = () => html`
  <div class="mp-speaker"><div class="a"></div><div class="b"></div><div class="c"></div></div>`;

const Box = ({b, size = 'home'}) => html`
  <div class=${`mp-box mp-box-${size}`} style=${{background:`radial-gradient(120% 100% at 30% 15%,${b.hi} 0%,${b.c} 55%,${b.lo} 100%)`}}>${b.n}</div>`;

export class MemoryPalaceApp extends Component {
  state = {...fresh(), screen:'home', hint:0, flipped:false, dx:0, dy:0, dragging:false, fly:null, dest:0, noAnim:false, squash:-1, toast:null, hop:null, hopStage:0, celebrate:false, celebStage:0, phase:0, countUp:0, sheet:null, sheetIn:false, revealed:false, zone:-1};
  timers = [];

  later(fn, ms){ this.timers.push(setTimeout(fn, ms)); }
  componentDidMount(){ const sc = this.props.startScreen; if (sc && sc !== 'home') this.go(sc); }
  componentDidUpdate(prev){ if (prev.startScreen !== this.props.startScreen && this.props.startScreen) this.go(this.props.startScreen); }
  componentWillUnmount(){ this.timers.forEach(clearTimeout); }
  dur(){ return this.props.quickMode ? 160 : 330; }

  go(sc){
    if (!SCREENS.includes(sc)) sc = 'home';
    this.timers.forEach(clearTimeout); this.timers = [];
    const base = {fly:null, dx:0, dy:0, dragging:false, hint:0, flipped:false, toast:null, hop:null, celebrate:false, sheet:null, sheetIn:false, revealed:false, zone:-1};
    if (sc === 'study'){
      this.setState(this.state.cards.every(c => c.done) ? {...base, ...fresh(), screen:'study'} : {...base, screen:'study'});
      return;
    }
    if (sc === 'complete'){
      // 남은 카드가 있으면(시작 화면을 바로 '완료'로 연 경우) 세 번째만 틀린 것으로 채운다
      let st = {...this.state};
      st.cards.forEach((c, i) => { if (!st.cards[i].done) Object.assign(st, applyRate(st, i, i !== 2)); });
      this.setState({...base, cards:st.cards, counts:st.counts, grown:st.grown, known:st.known, missed:st.missed, firstFour:st.firstFour, idx:st.cards.length, screen:'complete', phase:0, countUp:0});
      this.later(() => this.setState({phase:1}), 450);
      this.later(() => {
        const tgt = this.state.known; let n = 0;
        const step = () => { n++; this.setState({countUp:Math.min(n, tgt)}); if (n < tgt) this.later(step, 120); };
        if (tgt > 0) step();
      }, 650);
      return;
    }
    this.setState({...base, screen:sc});
  }

  rate(known){
    const s = this.state; if (s.fly || s.idx >= s.cards.length) return;
    const c = s.cards[s.idx];
    this.setState({fly:known ? 'r' : 'l', dest:known ? c.box - 1 : 0, dragging:false});
    this.later(() => this.land(known), this.dur());
  }

  land(known){
    const s = this.state, r = applyRate(s, s.idx, known), idx = s.idx + 1, last = idx >= s.cards.length;
    try { navigator.vibrate && navigator.vibrate(12); } catch(e){}
    this.setState({...r, idx, fly:null, noAnim:true, hint:0, flipped:false, dx:0, dy:0, squash:r.dest, hopStage:0, celebStage:0});
    requestAnimationFrame(() => requestAnimationFrame(() => this.setState({noAnim:false, hopStage:r.hop ? 1 : 0, celebStage:r.celebrate ? 1 : 0})));
    this.later(() => this.setState({squash:-1}), 180);
    if (r.hop){
      this.later(() => this.setState({hopStage:2}), 190);
      this.later(() => this.setState({hop:null, hopStage:0, squash:r.hop.to}), 370);
      this.later(() => this.setState({squash:-1}), 560);
    }
    if (r.toast){ const id = this.toastId = (this.toastId || 0) + 1; this.later(() => { if (this.toastId === id) this.setState({toast:null}); }, 1800); }
    if (r.celebrate) this.later(() => this.setState({celebrate:false, celebStage:0}), 1000);
    if (last) this.later(() => this.go('complete'), r.hop ? 1000 : 650);
  }

  // 카드 끌기: 짧게 누르면 뒤집기, 좌우 90px 넘게 밀면 평가, 위로 50px 밀면 힌트
  onDown = e => {
    if (this.state.fly) return;
    const el = e.currentTarget; try { el.setPointerCapture(e.pointerId); } catch(err){}
    const rect = el.getBoundingClientRect();
    this.drag = {x:e.clientX, y:e.clientY, m:0, s:(rect.width / el.offsetWidth) || 1};
    this.setState({dragging:true});
  };
  onMove = e => {
    const d = this.drag; if (!d) return;
    const dx = (e.clientX - d.x) / d.s, dy = (e.clientY - d.y) / d.s;
    d.m = Math.max(d.m, Math.hypot(dx, dy));
    this.setState({dx, dy});
  };
  onUp = () => {
    const d = this.drag; if (!d) return; this.drag = null;
    const {dx, dy} = this.state;
    if (d.m < 8){ this.setState(s => ({dragging:false, dx:0, dy:0, flipped:!s.flipped})); return; }
    if (dx > 90) return this.rate(true);
    if (dx < -90) return this.rate(false);
    if (dy < -50 && Math.abs(dx) < 70 && !this.state.flipped) this.setState(s => ({hint:Math.min(2, s.hint + 1)}));
    this.setState({dragging:false, dx:0, dy:0});
  };

  onPick = e => {
    const id = e.detail && e.detail.id;
    if (!id){ if (this.state.sheet) this.closeSheet(); return; }
    this.setState({sheet:id, revealed:false, sheetIn:false});
    requestAnimationFrame(() => requestAnimationFrame(() => this.setState({sheetIn:true})));
  };
  closeSheet = () => { this.setState({sheetIn:false}); this.later(() => this.setState({sheet:null, revealed:false}), 260); };

  stop = e => e.stopPropagation();
  speak = e => {
    e.stopPropagation();
    const c = this.state.cards[this.state.idx]; if (!c) return;
    try { const u = new SpeechSynthesisUtterance(c.id); u.lang = 'en-US'; u.rate = .9; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch(err){}
  };
  nextHint = e => { e.stopPropagation(); this.setState(st => ({hint:Math.min(2, st.hint + 1)})); };

  render(props, s){
    const dark = !!props.dark, th = dark ? THEMES.dark : THEMES.light;
    const box = i => boxColors(i, dark);
    const placeStyle = props.placeStyle || 'clay', theme = dark ? 'dark' : 'light';
    const cards = s.cards, total = cards.length, left = cards.filter(c => !c.done).length;
    const items = [
      ...cards.map(c => ({id:c.id, zone:c.zone, stage:STAGE[c.box-1], wither:!!c.wither, due:!c.done})),
      ...EXTRA.map(e => ({id:e.id, zone:e.zone, stage:STAGE[e.box-1], wither:false, due:false}))
    ];
    const v = {
      th, box, placeStyle, theme, left, total,
      itemsJson:JSON.stringify(items),
      placeSub:left ? `반짝이는 나무 ${left}그루가 기다려요` : '오늘 숲 돌보기 끝',
      boxes:BOXDEF.map((b, i) => ({...box(i), n:b.n, name:b.name, count:s.counts[i], stackH:stackH(s.counts[i])}))
    };
    return html`
      <div class="mp" style=${th}>
        <${StatusBar} />
        ${s.screen === 'home' && this.renderHome(s, v)}
        ${s.screen === 'study' && this.renderStudy(s, v)}
        ${s.screen === 'complete' && this.renderComplete(s, v)}
        ${s.screen === 'place' && this.renderPlace(s, v)}
        <div class="mp-homebar"></div>
      </div>`;
  }

  renderHome(s, v){
    const {left, total} = v;
    return html`
      <div class="mp-screen mp-home" data-screen-label="01 홈">
        <div class="mp-home-top">
          <div class="mp-greet">지우님, 반가워요</div>
          <div class="mp-streak"><div class="mp-streak-sun"></div><span>7일째 이어가는 중</span></div>
        </div>

        <div class="mp-hero">
          <div class="mp-hero-kicker">오늘의 복습</div>
          <div class="mp-hero-title">${left ? `오늘 ${left}장만` : '오늘 할 일 끝!'}<br />${left ? '보면 돼요' : '내일 또 만나요'}</div>
          <div class="mp-hero-sub">${left ? '2분이면 끝나요' : '숲에 들러 자란 나무를 봐요'}</div>
          <button class="mp-btn-primary mp-btn-hero" onClick=${() => this.go('study')}>
            ${left === total ? '시작하기' : left ? '이어서 하기' : '처음부터 다시 해 보기'}
          </button>
        </div>

        <div class="mp-panel">
          <div class="mp-panel-title">내 네 상자</div>
          <div class="mp-grid4 mp-grid4-tight">
            ${v.boxes.map(b => html`
              <div class="mp-boxcol">
                <div class="mp-boxstack">
                  <div class="mp-stack" style=${{height:`${b.stackH}px`}}></div>
                  <${Box} b=${b} />
                </div>
                <div class="mp-boxname">${b.name}</div>
                <div class="mp-boxcount">${b.count}장</div>
              </div>`)}
          </div>
        </div>

        <div class="mp-forest-card" onClick=${() => this.go('place')}>
          <div class="mp-forest-card-dio">
            <forest-diorama variant=${v.placeStyle} theme=${v.theme} items=${v.itemsJson} interactive="false" autorotate="true" zoom="1.5"></forest-diorama>
          </div>
          <div class="mp-forest-card-head">
            <div><div class="mp-forest-card-title">영어 숲</div><div class="mp-sub13">${v.placeSub}</div></div>
            <div class="mp-pill">둘러보기</div>
          </div>
        </div>

        <div class="mp-boss" onClick=${() => {}}>
          <div class="mp-boss-face"><i class="eye l"></i><i class="eye r"></i><i class="blush l"></i><i class="blush r"></i></div>
          <div class="mp-boss-text"><div class="mp-boss-title">이번 주 보스가 나타났어요</div><div class="mp-sub13">가장 헷갈린 단어 12개 · 일요일까지</div></div>
          <div class="mp-chev">›</div>
        </div>
      </div>`;
  }

  renderStudy(s, v){
    const {th, box, total} = v, fd = this.dur(), quick = !!this.props.quickMode;
    const curC = s.cards[s.idx], nxtC = s.cards[s.idx + 1];
    const cur = wordView(curC, box);
    const pipOff = this.props.dark ? '#3B4043' : '#DDD6C8';
    const pips = curC ? Array.from({length:GMAX}, (_, k) => k < curC.gauge ? th['--accent'] : pipOff) : [];

    // 카드는 세 겹으로 움직인다: 바깥(가로) · 가운데(세로) · 안쪽(기울기·축소). 날아갈 때 각자 다른 곡선을 써서 포물선이 된다.
    let oT, oTr, mT, mTr, iT, iTr;
    if (s.fly){
      oT = `translateX(${BOXX[s.dest]}px)`; oTr = `transform ${fd}ms cubic-bezier(.3,.5,.45,1)`;
      mT = 'translateY(355px)'; mTr = `transform ${fd}ms cubic-bezier(.45,-0.28,.8,.9)`;
      iT = `scale(.1) rotateZ(${s.fly === 'r' ? 20 : -20}deg)`; iTr = `transform ${fd}ms cubic-bezier(.4,0,.9,.6)`;
    } else {
      const {dx, dy} = s;
      oT = `translateX(${dx}px)`; mT = `translateY(${dy < 0 ? dy*.4 : dy*.15}px)`;
      iT = `rotateY(${dx*.07}deg) rotateZ(${dx*.04}deg) rotateX(${dy < 0 ? -dy*.06 : 0}deg)`;
      oTr = mTr = iTr = (s.dragging || s.noAnim) ? 'none' : `transform 440ms ${SPRING}`;
    }
    const stag = k => s.flipped
      ? {opacity:1, transform:'none', transition:`opacity 320ms ease ${160 + k*160}ms, transform 460ms ${SPRING} ${160 + k*160}ms`}
      : {opacity:0, transform:'translateY(12px)', transition:'none'};
    const clamp = x => Math.max(0, Math.min(1, x));
    const destOpen = i => (s.dragging && s.dx > 30 && curC && i === curC.box - 1) || (s.dragging && s.dx < -30 && i === 0) || (s.fly && i === s.dest);
    const hintEase = 'max-height 380ms cubic-bezier(.34,1.3,.64,1), opacity 300ms';

    return html`
      <div class="mp-screen" data-screen-label="02 학습">
        <div class="mp-study-top">
          <button class="mp-roundbtn" onClick=${() => this.go('home')}>×</button>
          <div class="mp-progress"><div style=${{width:`${(s.idx/total)*100}%`}}></div></div>
          <div class="mp-progress-label">${Math.min(s.idx + 1, total)} / ${total}</div>
        </div>

        ${s.toast && html`<div class="mp-toast-wrap"><div class="mp-toast">${s.toast}</div></div>`}

        <div class="mp-deck">
          ${nxtC && html`
            <div class="mp-card mp-card-next" style=${{transform:s.fly ? 'translateY(0) scale(1)' : 'translateY(16px) scale(.94)', transition:s.fly ? `transform ${Math.round(fd*.8)}ms ease-out` : 'none'}}>
              <div class="mp-card-bar"></div>
              <div class="mp-card-word" style=${{opacity:s.fly ? 1 : 0}}>
                <div class="mp-word">${nxtC.id}</div>
                <div class="mp-ipa">${(WORDS[nxtC.id] || {}).ipa}</div>
              </div>
              <div class="mp-card-bar"></div>
            </div>`}

          ${cur && html`
            <div class="mp-card-drag" onPointerDown=${this.onDown} onPointerMove=${this.onMove} onPointerUp=${this.onUp} onPointerCancel=${this.onUp} style=${{transform:oT, transition:oTr}}>
              <div class="mp-card-mid" style=${{transform:mT, transition:mTr}}>
                <div class="mp-card-3d" style=${{transform:iT, transition:iTr}}>
                  <div class="mp-card-3d" style=${{transform:`rotateY(${s.flipped ? 180 : 0}deg)`, transition:s.noAnim ? 'none' : `transform ${quick ? 260 : 580}ms cubic-bezier(.3,1.35,.5,1)`}}>

                    <div class="mp-card mp-face">
                      <div class="mp-card-bar mp-card-head">
                        <div class="mp-boxchip">
                          <div class="mp-boxchip-sw" style=${{background:cur.boxC}}></div>
                          <span>${cur.boxName}</span>
                          <div class="mp-pips">${pips.map(c => html`<div style=${{background:c}}></div>`)}</div>
                        </div>
                        <button class="mp-speak" aria-label="발음 듣기" onPointerDown=${this.stop} onClick=${this.speak}><${SpeakerIcon} /></button>
                      </div>
                      <div class="mp-card-word">
                        <div class="mp-word">${cur.id}</div>
                        <div class="mp-ipa">${cur.ipa}</div>
                        <div class="mp-hint-wrap" style=${{maxHeight:s.hint >= 1 ? '140px' : '0px', opacity:s.hint >= 1 ? 1 : 0, transition:hintEase}}>
                          <div class="mp-imgph mp-hint-img"><span class="b">힌트 1 · 고리 이미지(글 없음)</span><span>${cur.img}</span></div>
                        </div>
                        <div class="mp-hint-wrap-2" style=${{maxHeight:s.hint >= 2 ? '70px' : '0px', opacity:s.hint >= 2 ? 1 : 0, transition:hintEase}}>
                          <div class="mp-hint2">“${cur.hint2}”</div>
                        </div>
                      </div>
                      <div class="mp-card-bar mp-card-foot">
                        ${s.hint < 2
                          ? html`<button class="mp-chipbtn" onPointerDown=${this.stop} onClick=${this.nextHint}>${s.hint === 0 ? '힌트 보기' : '힌트 하나 더'}</button>`
                          : html`<div class="mp-sub13">탭하면 뜻이 보여요</div>`}
                      </div>
                    </div>

                    <div class="mp-card mp-face mp-back">
                      <div class="mp-back-head">${cur.id} <span>${cur.ipa}</span></div>
                      <div class="mp-mean-row"><span class="mp-pos">${cur.pos}</span><span class="mp-mean">${cur.mean}</span></div>
                      <div class="mp-hookbox" style=${stag(0)}>
                        <div class="mp-hook-k">암기 고리</div>
                        <div class="mp-hook">${cur.hook}</div>
                        <div class="mp-root">어원 · ${cur.root}</div>
                      </div>
                      <div class="mp-imgph mp-back-img" style=${stag(1)}>고리 이미지 · ${cur.img}</div>
                      <div class="mp-example" style=${stag(2)}>
                        <div class="mp-ex">${cur.exPre}<b>${cur.exWord}</b>${cur.exPost}</div>
                        <div class="mp-exko">${cur.exKo}</div>
                      </div>
                    </div>
                  </div>

                  <div class="mp-stamp mp-stamp-yes" style=${{opacity:s.fly === 'r' ? 1 : clamp(s.dx/90)}}>알아요</div>
                  <div class="mp-stamp mp-stamp-no" style=${{opacity:s.fly === 'l' ? 1 : clamp(-s.dx/90)}}>모르겠어요</div>
                </div>
              </div>
            </div>`}
        </div>

        <div class="mp-rate">
          <button class="mp-btn-warm" onClick=${() => this.rate(false)}>모르겠어요</button>
          <button class="mp-btn-primary mp-btn-rate" onClick=${() => this.rate(true)}>알아요</button>
        </div>

        <div class="mp-study-boxes mp-grid4">
          ${BOXDEF.map((b, i) => {
            const c = box(i);
            return html`
              <div class="mp-boxcol mp-boxcol-6">
                <div class="mp-sbox" style=${{transform:s.squash === i ? 'scale(1.1,.86)' : 'none'}}>
                  <div class="mp-sbox-hole" style=${{background:c.lo}}></div>
                  <${Box} b=${{...c, n:b.n}} size="study" />
                  <div class="mp-sbox-lid" style=${{background:`linear-gradient(180deg,${c.hi},${c.c})`, transform:destOpen(i) ? 'translate(-5px,-12px) rotate(-26deg)' : 'none'}}></div>
                </div>
                <div class="mp-boxname mp-boxname-sm">${b.name}</div>
              </div>`;
          })}
        </div>

        ${s.hop && html`
          <div class="mp-hop" style=${{left:`${24 + 42.75 + 85.5*s.hop.from - 11}px`, transform:s.hopStage >= 1 ? `translateX(${85.5*(s.hop.to - s.hop.from)}px)` : 'none'}}>
            <div style=${{transform:s.hopStage === 1 ? 'translateY(-48px) rotate(10deg)' : 'none', transition:s.hopStage === 1 ? 'transform 180ms cubic-bezier(.2,.7,.4,1)' : 'transform 170ms cubic-bezier(.6,0,.9,.5)'}}></div>
          </div>`}
        ${s.celebrate && Array.from({length:10}, (_, k) => {
          const a = k/10*Math.PI*2, r = 46 + (k%3)*10;
          return html`<div class="mp-confetti" style=${{left:`${24 + 42.75 + 85.5*3 - 4}px`, background:['#FFD66B','#F7B8C8','#A9DFC3','#BDC7F4','#F7C6A3'][k%5], transform:s.celebStage ? `translate(${Math.cos(a)*r}px,${Math.sin(a)*r - 20}px) scale(1)` : 'scale(.3)', opacity:s.celebStage ? 0 : 1}}></div>`;
        })}
      </div>`;
  }

  renderComplete(s, v){
    const {box} = v;
    return html`
      <div class="mp-screen mp-complete" data-screen-label="06 세션 완료">
        <div class="mp-center">
          <div class="mp-done-k">오늘 할 일 끝!</div>
          <div class="mp-count">${s.countUp}<span>장</span></div>
          <div class="mp-done-t">외웠어요</div>
          <div class="mp-done-s">${s.missed ? `${s.missed}장은 내일 다시 만나요` : '모두 기억하고 있어요'}</div>
        </div>
        <div class="mp-drop">
          ${s.cards.map((c, i) => html`
            <div class="mp-dropcard" style=${{left:`${85.5*(c.box-1) + 42.75 - 13 + (i%2 ? 7 : -7)}px`, transform:s.phase ? 'translateY(88px) scale(.45)' : `translateY(${(i%3)*6}px) rotate(${i%2 ? 6 : -6}deg)`, opacity:s.phase ? 0 : 1, transition:`transform 540ms cubic-bezier(.5,-0.35,.8,.6) ${i*150}ms, opacity 160ms ease ${i*150 + 400}ms`}}></div>`)}
          <div class="mp-drop-boxes mp-grid4">
            ${v.boxes.map(b => html`
              <div class="mp-boxcol mp-boxcol-6"><${Box} b=${b} size="done" /><div class="mp-boxname mp-boxname-sm">${b.name}</div></div>`)}
          </div>
        </div>
        <div class="mp-section-t">숲에 새로 자란 것</div>
        <div class="mp-grown">
          ${s.grown.map(g => html`
            <div class="mp-grown-row">
              <div class="mp-grown-dot" style=${{background:`radial-gradient(circle at 35% 30%,#D6F1E3,${box(g.box-1).c} 70%)`}}></div>
              <div><b>${g.id}</b> <span class="mp-mute">${g.kind === 'revive' ? '다시 살아났어요' : GROW_KO[g.box-1]}</span></div>
            </div>`)}
          ${!s.grown.length && html`<div class="mp-grown-empty">숲이 조금 더 짙어졌어요</div>`}
        </div>
        <div class="mp-tomorrow"><div class="t">내일 8장 만나요</div><div class="mp-sub13">오후 9시에 알려 드릴게요</div></div>
        <div class="mp-flex1"></div>
        <button class="mp-btn-primary mp-btn-forest" onClick=${() => this.go('place')}>내 숲 보러 가기</button>
        <button class="mp-btn-ghost" onClick=${() => this.go('home')}>홈으로</button>
      </div>`;
  }

  renderPlace(s, v){
    const {th, box} = v;
    const all = [...s.cards, ...EXTRA];
    const si = s.sheet ? all.find(x => x.id === s.sheet) : null;
    let sw = null;
    if (si){
      sw = wordView(si, box);
      sw.stage = `${STAGE_KO[si.box-1]} · ${si.box}번 상자`; sw.due = si.done === false; sw.wither = !!si.wither;
    }
    return html`
      <div class="mp-screen mp-place" data-screen-label="07 기억의 장소">
        <div class="mp-place-dio" onitempick=${this.onPick}>
          <forest-diorama variant=${v.placeStyle} theme=${v.theme} items=${v.itemsJson} pick=${s.sheet || ''} zone=${String(s.zone)} interactive="true" autorotate="false" zoom="1.05"></forest-diorama>
        </div>
        <div class="mp-place-head">
          <button class="mp-roundbtn mp-roundbtn-lg" onClick=${() => this.go('home')}>‹</button>
          <div><div class="mp-place-title">영어 숲</div><div class="mp-sub13">고교 필수 영단어 · 구역 3곳</div></div>
        </div>
        <div class="mp-place-badge"><div class="mp-spark"></div>${v.placeSub}</div>
        <div class="mp-place-foot">
          <div class="mp-place-tip">끌어서 돌리고, 두 손가락으로 확대해요</div>
          <div class="mp-zones">
            ${ZONES.map(z => html`
              <button class="mp-zone" style=${{background:s.zone === z.v ? th['--ink'] : th['--surf'], color:s.zone === z.v ? th['--bg'] : th['--ink']}} onClick=${() => this.setState({zone:z.v})}>${z.label}</button>`)}
          </div>
        </div>

        ${sw && html`
          <div class="mp-scrim" style=${{opacity:s.sheetIn ? 1 : 0}} onClick=${e => { e.stopPropagation(); this.closeSheet(); }}></div>
          <div class="mp-sheet" data-screen-label="08 아이템 상세" style=${{transform:s.sheetIn ? 'translateY(0)' : 'translateY(105%)'}} onClick=${() => { if (!s.revealed) this.setState({revealed:true}); }}>
            <div class="mp-grab"></div>
            <div class="mp-tags">
              <div class="mp-tag"><div class="mp-tag-sw" style=${{background:sw.boxC}}></div>${sw.stage}</div>
              ${sw.due && html`<div class="mp-tag mp-tag-accent">오늘 볼 단어</div>`}
              ${sw.wither && html`<div class="mp-tag mp-tag-warm">조금 시들었어요</div>`}
            </div>
            <div class="mp-sheet-word">${sw.id}</div>
            <div class="mp-sheet-ipa">${sw.ipa}</div>
            ${!s.revealed ? html`
              <div class="mp-ask">무슨 뜻일까요?</div>
              <div class="mp-ask-btn">한 번 더 누르면 답이 보여요</div>
            ` : html`
              <div class="mp-mean-row mp-mean-row-sheet"><span class="mp-pos">${sw.pos}</span><span class="mp-mean mp-mean-sheet">${sw.mean}</span></div>
              <div class="mp-hookbox mp-hookbox-sheet">
                <div class="mp-hook-k">암기 고리</div>
                <div class="mp-hook">${sw.hook}</div>
                <div class="mp-root">어원 · ${sw.root}</div>
              </div>
              <div class="mp-ex mp-ex-sheet">${sw.exPre}<b>${sw.exWord}</b>${sw.exPost}</div>
              <div class="mp-exko">${sw.exKo}</div>
              ${(sw.nuance || []).length > 0 && html`
                <div class="mp-nuance-t">비슷한 말, 다른 느낌</div>
                <div class="mp-nuance">${sw.nuance.map(n => html`<div><b>${n.w}</b><span>${n.d}</span></div>`)}</div>`}
            `}
          </div>`}
      </div>`;
  }
}
