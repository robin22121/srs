import { Redirect } from 'expo-router';
import { diagnosisVisible } from '../src/home/firstRun';
import { DiagnosisScreen } from '../src/screens/diagnosis/DiagnosisScreen';

export default function Screen() {
  if (!diagnosisVisible()) return <Redirect href="/" />;
  return <DiagnosisScreen />;
}
