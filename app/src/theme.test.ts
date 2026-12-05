import { fontFamilyFor } from './theme';

test('fontWeight → 글꼴: 400·없음 Regular, 600·700·bold SemiBold, 800·900 ExtraBold', () => {
  expect(fontFamilyFor(undefined)).toBe('Pretendard-Regular');
  expect(fontFamilyFor('normal')).toBe('Pretendard-Regular');
  expect(fontFamilyFor('400')).toBe('Pretendard-Regular');
  expect(fontFamilyFor('500')).toBe('Pretendard-Regular');
  expect(fontFamilyFor('600')).toBe('Pretendard-SemiBold');
  expect(fontFamilyFor('700')).toBe('Pretendard-SemiBold');
  expect(fontFamilyFor('bold')).toBe('Pretendard-SemiBold');
  expect(fontFamilyFor(700)).toBe('Pretendard-SemiBold');
  expect(fontFamilyFor('800')).toBe('Pretendard-ExtraBold');
  expect(fontFamilyFor('900')).toBe('Pretendard-ExtraBold');
});
