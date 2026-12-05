import { Link, type Href } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Text } from '../ui/Text';
import { colors, fonts, radii } from '../theme';

type Props = { title: string; subtitle?: string; links?: { href: Href; label: string }[] };

export function Placeholder({ title, subtitle, links }: Props) {
  return (
    <View style={styles.root}>
      <Text accessibilityRole="header" style={styles.title}>{title}</Text>
      {subtitle ? <Text style={styles.sub}>{subtitle}</Text> : null}
      {links?.map((l) => (
        <Link key={l.label} href={l.href} style={styles.link}>{l.label}</Link>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg, padding: 24, paddingTop: 64, gap: 14 },
  title: { fontSize: fonts.heroTitle, fontWeight: '800', color: colors.ink, letterSpacing: -0.6 },
  sub: { fontSize: fonts.body, color: colors.mute },
  link: {
    backgroundColor: colors.surf, color: colors.accentInk, fontSize: 17, fontWeight: '800',
    paddingVertical: 16, paddingHorizontal: 20, borderRadius: radii.button, overflow: 'hidden',
  },
});