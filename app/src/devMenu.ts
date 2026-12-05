// 개발자 메뉴(/dev) 열림 판정: 개발 실행(__DEV__)이거나 EXPO_PUBLIC_DEV_MENU=1 로 만든 빌드(내부 preview)일 때만.
export const devMenuEnabled = () => __DEV__ || process.env.EXPO_PUBLIC_DEV_MENU === '1';
