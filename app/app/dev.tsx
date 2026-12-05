import { Redirect } from 'expo-router';
import { devMenuEnabled } from '../src/devMenu';
import { DevScreen } from '../src/screens/dev/DevScreen';

export default function Screen() {
  if (!devMenuEnabled()) return <Redirect href="/" />;
  return <DevScreen />;
}
