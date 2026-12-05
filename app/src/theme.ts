// 디자인 시안(web/css/app.css, web/js/data.js)의 밝은 톤 토큰.
export const colors = {
  bg: '#F5F3EE',
  surf: '#FFFFFF',
  surf2: '#ECE8E0',
  chip: '#F1EEE7',
  ink: '#1E2320',
  mute: '#686E6A',
  line: 'rgba(30,35,32,.09)',
  cardA: '#FFFFFF',
  cardB: '#F4F1EA',
  edge: '#E0D9CB',
  shadow: 'rgba(80,64,40,.13)',
  accent: '#3FB98A',
  accentInk: '#17785A',
  accentSoft: '#DDF3E8',
  warmInk: '#A1520F',
  warmSoft: '#FDE9D6',
  warmEdge: '#F3CFAE',
  btnTop: '#72D6AC',
  btnEdge: '#2E9A72',
  btnInk: '#0E2B20',
} as const;

// 복습 상자 4단계 (밝은 테마): [본색, 밝은색, 어두운 가장자리]
export const boxColors = [
  { name: '처음 만남', tones: ['#F7C6A3', '#FCE3D0', '#E3A47C'] },
  { name: '익히는 중', tones: ['#F4DC92', '#FBEFC6', '#DDBE66'] },
  { name: '거의 외움', tones: ['#A9DFC3', '#D6F1E3', '#7FC5A2'] },
  { name: '장기 기억', tones: ['#BDC7F4', '#E0E5FB', '#95A2E0'] },
] as const;

/** 글꼴 이름(app/app/_layout.tsx 가 같은 이름으로 불러온다). 굵기 3종: 400 / 600·700 / 800. */
export const FONT_REGULAR = 'Pretendard-Regular';
export const FONT_SEMIBOLD = 'Pretendard-SemiBold';
export const FONT_EXTRABOLD = 'Pretendard-ExtraBold';

/** style 의 fontWeight 에 맞는 글꼴 이름. */
export function fontFamilyFor(weight: string | number | undefined): string {
  const w = weight === 'bold' ? 700 : Number(weight);
  if (w >= 800) return FONT_EXTRABOLD;
  if (w >= 600) return FONT_SEMIBOLD;
  return FONT_REGULAR;
}

export const fonts = {
  family: FONT_REGULAR,
  heroTitle: 31,
  title: 24,
  body: 15,
  sub: 13,
} as const;

export const radii = { card: 30, button: 20, pill: 999 } as const;