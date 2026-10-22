// 암기 궁전 1차 시안 — 콘텐츠와 세션 규칙.
// 학습 세션은 라이트너 상자 4개를 쓴다: 맞히면 게이지가 차고, GMAX만큼 차면 다음 상자로 올라간다.
// 틀리면 1번 상자로 돌아가고, 1번보다 높던 단어는 숲에서 시든다.

export const GMAX = 2;

export const BOXDEF = [
  {n:1, name:'처음 만남', l:['#F7C6A3','#FCE3D0','#E3A47C'], d:['#C98A63','#E3AC88','#9E6645']},
  {n:2, name:'익히는 중', l:['#F4DC92','#FBEFC6','#DDBE66'], d:['#C2A55A','#DCC27C','#957C3A']},
  {n:3, name:'거의 외움', l:['#A9DFC3','#D6F1E3','#7FC5A2'], d:['#5FA885','#80C3A2','#3F8464']},
  {n:4, name:'장기 기억', l:['#BDC7F4','#E0E5FB','#95A2E0'], d:['#7D8AC9','#9DA8DE','#5A66A6']}
];

// 학습 화면 아래 상자 4개의 가로 중심(카드 영역 중앙 기준, px)
export const BOXX = [-128.25, -42.75, 42.75, 128.25];

export const STAGE = ['seed','sprout','sapling','tree'];
export const STAGE_KO = ['씨앗','새싹','어린나무','큰 나무'];
export const GROW_KO = ['씨앗으로 돌아갔어요','새싹이 돋았어요','어린나무로 자랐어요','큰 나무가 됐어요'];

export const WORDS = {
  abandon:{ipa:'/əˈbændən/', pos:'동', mean:'버리다, 떠나다, 포기하다', root:"고대 프랑스어 'a bandon'(남의 통제 아래) → 남의 손에 넘겨 버려두다", hook:'“어? 반도에 배를 버리고 갔네!”', hint2:'어? 반도에 ___', img:'안개 낀 반도 해안에 버려진 녹슨 배 한 척', ex:['The crew had to ','abandon',' the sinking ship.'], exKo:'선원들은 가라앉는 배를 버려야 했다.', nuance:[{w:'abandon',d:'완전히 두고 떠남'},{w:'desert',d:'의무를 저버리고 떠남'},{w:'give up',d:'노력·습관 포기'},{w:'quit',d:'일·습관 그만둠'}]},
  vivid:{ipa:'/ˈvɪvɪd/', pos:'형', mean:'생생한, 선명한', root:'라틴어 vivere(살다) → 살아 있는 듯한', hook:'“물감을 비비드니 색이 살아나요”', hint2:'물감을 비비드니 ___', img:'물감을 비비자 캔버스 속 꽃이 살아나는 장면', ex:['She has a ','vivid',' memory of her first day at school.'], exKo:'그녀는 학교 첫날을 생생하게 기억한다.'},
  reluctant:{ipa:'/rɪˈlʌktənt/', pos:'형', mean:'꺼리는, 마지못한', root:'re(거슬러) + luct(버티다) → 뒤로 버티는', hook:'“릴(reel)을 억지로 감는 낚시꾼”', hint2:'릴을 ___ 감는 낚시꾼', img:'낚싯대 릴을 마지못해 천천히 감는 낚시꾼', ex:['He was ','reluctant',' to admit his mistake.'], exKo:'그는 실수를 인정하기를 꺼렸다.'},
  consume:{ipa:'/kənˈsuːm/', pos:'동', mean:'소비하다, 다 써 버리다', root:'con(완전히) + sume(취하다) → 몽땅 가져가 쓰다', hook:'“큰 숨 한 번에 공기를 다 써 버려요”', hint2:'큰 숨 한 번에 ___', img:'크게 숨을 들이켜 풍선 속 공기를 다 마신 아이', ex:['This heater ','consumes',' a lot of electricity.'], exKo:'이 난방기는 전기를 많이 쓴다.'},
  inevitable:{ipa:'/ɪnˈevɪtəbl/', pos:'형', mean:'피할 수 없는, 불가피한', root:'in(아니다) + evit(피하다) + able(할 수 있는)', hook:'“이 내 비(雨)는 피할 수 없지”', hint2:'in + 피하다 + able', img:'우산 없이 쏟아지는 소나기를 맞는 사람', ex:['Change is ','inevitable','.'], exKo:'변화는 피할 수 없다.'},
  accept:{ipa:'/əkˈsept/', pos:'동', mean:'받아들이다', root:'ac(~쪽으로) + cept(잡다) → 내 쪽으로 잡아 받다', hook:'“손을 쭉, 내 쪽으로 잡아 받아요”', img:'', ex:['She ','accepted',' the invitation.'], exKo:'그녀는 초대를 받아들였다.'},
  wander:{ipa:'/ˈwɑːndər/', pos:'동', mean:'헤매다, 돌아다니다', root:'고대 영어 wandrian(이리저리 움직이다)', hook:'“원더랜드를 헤매는 앨리스”', img:'', ex:['We ','wandered',' around the old town.'], exKo:'우리는 구시가지를 돌아다녔다.'},
  ancient:{ipa:'/ˈeɪnʃənt/', pos:'형', mean:'고대의, 아주 오래된', root:'라틴어 ante(앞) → 훨씬 앞선 시대의', hook:'“앤(ante), 앞서고 또 앞선 옛날”', img:'', ex:['They visited an ','ancient',' temple.'], exKo:'그들은 고대 사원을 찾았다.'},
  gather:{ipa:'/ˈɡæðər/', pos:'동', mean:'모으다, 모이다', root:'고대 영어 gaderian(한데 모으다)', hook:'“같어(같이) 모여!”', img:'', ex:['People ','gathered',' in the square.'], exKo:'사람들이 광장에 모였다.'},
  fragile:{ipa:'/ˈfrædʒaɪl/', pos:'형', mean:'깨지기 쉬운, 연약한', root:'frag(깨다) → fragment(조각)와 같은 뿌리', hook:'“프래그(frag)! 깨지는 소리”', img:'', ex:['Be careful, the glass is ','fragile','.'], exKo:'조심해, 그 유리는 깨지기 쉬워.'},
  shelter:{ipa:'/ˈʃeltər/', pos:'명', mean:'피난처, 보호소', root:'shield(방패) + -ter → 막아 주는 곳', hook:'“쉘(조개껍데기) 터 — 껍데기 속 안전한 터”', img:'', ex:['They found ','shelter',' from the rain.'], exKo:'그들은 비를 피할 곳을 찾았다.'}
};

export const SESSION = [
  {id:'abandon', box:2, gauge:1, zone:0},
  {id:'vivid', box:3, gauge:1, zone:0},
  {id:'reluctant', box:1, gauge:0, zone:1, wither:true},
  {id:'consume', box:1, gauge:1, zone:1},
  {id:'inevitable', box:2, gauge:0, zone:2}
];

export const EXTRA = [
  {id:'accept', box:4, zone:0}, {id:'wander', box:3, zone:0},
  {id:'ancient', box:3, zone:1}, {id:'gather', box:4, zone:1},
  {id:'fragile', box:2, zone:2}, {id:'shelter', box:1, zone:2}
];

export const ZONES = [{label:'전체', v:-1}, {label:'1구역 · 시작의 숲길', v:0}, {label:'2구역 · 개울가', v:1}, {label:'3구역 · 언덕', v:2}];

export const THEMES = {
  light:{'--bg':'#F5F3EE','--surf':'#FFFFFF','--surf2':'#ECE8E0','--chip':'#F1EEE7','--ink':'#1E2320','--mute':'#686E6A','--line':'rgba(30,35,32,.09)','--cardA':'#FFFFFF','--cardB':'#F4F1EA','--edge':'#E0D9CB','--shadow':'rgba(80,64,40,.13)','--accent':'#3FB98A','--accentInk':'#17785A','--accentSoft':'#DDF3E8','--warmInk':'#A1520F','--warmSoft':'#FDE9D6','--warmEdge':'#F3CFAE','--sky1':'#E4F1E7','--sky2':'#F5F3EE','--scrim':'rgba(30,35,32,.22)'},
  dark:{'--bg':'#131516','--surf':'#1E2123','--surf2':'#2E3235','--chip':'#272B2E','--ink':'#F0F0EB','--mute':'#A3A8A4','--line':'rgba(255,255,255,.09)','--cardA':'#2A2E31','--cardB':'#222628','--edge':'#0B0D0E','--shadow':'rgba(0,0,0,.45)','--accent':'#4CC79A','--accentInk':'#74DDB5','--accentSoft':'#1B3A2E','--warmInk':'#FFC08A','--warmSoft':'#3B2A1B','--warmEdge':'#1E150C','--sky1':'#0E191B','--sky2':'#131516','--scrim':'rgba(0,0,0,.5)'}
};

export function fresh(){
  return {cards:SESSION.map(c => ({...c, done:false})), counts:[18,42,67,120], known:0, missed:0, grown:[], firstFour:false, idx:0};
}

// 카드 i를 평가한 결과. 상태는 바꾸지 않고 새 값만 돌려준다.
export function applyRate(s, i, known){
  const cards = s.cards.slice(), c = {...cards[i]}, counts = s.counts.slice();
  const grown = s.grown.slice();
  let toast = null, hop = null, celebrate = false, firstFour = s.firstFour, kn = s.known, missed = s.missed;
  const dest = known ? c.box - 1 : 0;
  counts[c.box-1] = Math.max(0, counts[c.box-1] - 1);
  if (known){
    kn++; const revived = !!c.wither; c.wither = false; c.gauge++;
    if (c.gauge >= GMAX && c.box < 4){
      hop = {from:c.box-1, to:c.box}; c.box++; c.gauge = 0; grown.push({id:c.id, box:c.box, kind:'grow'});
      toast = `${c.id} · ${BOXDEF[c.box-1].name} 상자로 폴짝`;
      if (c.box === 4 && !firstFour){ celebrate = true; firstFour = true; }
    } else if (revived){ grown.push({id:c.id, box:c.box, kind:'revive'}); toast = `${c.id} 나무가 다시 살아났어요`; }
  } else {
    missed++; if (c.box > 1) c.wither = true; c.box = 1; c.gauge = 0; toast = '괜찮아요, 다시 만나요';
  }
  counts[c.box-1]++; c.done = true; cards[i] = c;
  return {cards, counts, grown, toast, hop, celebrate, firstFour, known:kn, missed, dest};
}

export function boxColors(i, dark){
  const d = BOXDEF[i][dark ? 'd' : 'l'];
  return {c:d[0], hi:d[1], lo:d[2]};
}

export function stackH(count){ return Math.round(8 + Math.sqrt(count)*3.2); }
