// 앱 전체 글꼴(Pretendard 굵기 3종) 적용: react-native 의 Text 대신 이것을 쓴다.
// 글꼴 파일마다 굵기가 따로라서, style 의 fontWeight 를 보고 알맞은 글꼴 이름으로 바꾸고 fontWeight 는 지운다.
// (React 19 는 함수 컴포넌트의 defaultProps 를 지원하지 않아 전역 설정 대신 감싸기를 쓴다.)
import { StyleSheet, Text as RNText, type StyleProp, type TextProps, type TextStyle } from 'react-native';
import { fontFamilyFor } from '../theme';

export function withFont(style: StyleProp<TextStyle>): TextStyle {
  const flat = StyleSheet.flatten(style) ?? {};
  return { ...flat, fontFamily: flat.fontFamily ?? fontFamilyFor(flat.fontWeight), fontWeight: undefined };
}

export function Text({ style, ...rest }: TextProps) {
  return <RNText {...rest} style={withFont(style)} />;
}
