import { Redirect } from 'expo-router';

import { useApp } from '@/lib/store';

/** Entry: language first, then login (or guest), then the home dashboard. */
export default function Index() {
  const languageChosen = useApp((s) => s.languageChosen);
  const onboarded = useApp((s) => s.onboarded);
  const token = useApp((s) => s.token);
  if (!languageChosen) return <Redirect href="/language" />;
  if (!token) return <Redirect href={onboarded ? '/login' : '/welcome'} />;
  return <Redirect href="/home" />;
}
