import { Placeholder } from '../src/screens/Placeholder';

export default function Home() {
  return (
    <Placeholder
      title="오늘 할 양"
      subtitle="암기 궁전"
      links={[
        { href: '/study', label: '학습' },
        { href: '/place', label: '기억의 장소' },
        { href: '/boss', label: '주간 보스전' },
        { href: '/diagnosis', label: '진단' },
        { href: '/settings', label: '설정' },
      ]}
    />
  );
}