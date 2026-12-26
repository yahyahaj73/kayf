import { Redirect } from 'expo-router';

/** Requests live on «إضافة صديق» now; old links still work. */
export default function Requests() {
  return <Redirect href="/search" />;
}
