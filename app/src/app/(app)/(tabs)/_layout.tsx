import { useCallback, useEffect } from 'react';
import { Platform } from 'react-native';
import { router, Tabs, useFocusEffect } from 'expo-router';

import { useAuth } from '@/auth/AuthProvider';
import { useChatEngine, useConversations, usePendingRequests } from '@/chat/ChatProvider';
import { KayfTabBar } from '@/components/KayfTabBar';

// Android opens on the camera once per launch, like Snapchat (the web app has
// no camera yet). Later visits to the tabs keep whatever tab was open.
let openedCamera = false;

export default function TabsLayout() {
  const engine = useChatEngine();
  const { state } = useAuth();
  // «السوق» isn't ready: only the owner sees it.
  const owner = state.user?.role === 'owner';
  const { conversations } = useConversations();
  const unread = (conversations ?? []).reduce((n, c) => (c.archived || c.muted ? n : n + c.unread), 0);
  // Red badge on «الأصدقاء» for new friend requests (live).
  const requests = usePendingRequests();

  useEffect(() => {
    if (Platform.OS !== 'android' || openedCamera) return;
    openedCamera = true;
    router.navigate('/camera');
  }, []);

  useFocusEffect(
    useCallback(() => {
      void engine?.refreshFriends();
    }, [engine]),
  );

  return (
    <Tabs screenOptions={{ headerShown: false }} tabBar={(props) => <KayfTabBar {...props} />}>
      <Tabs.Screen name="index" options={{ title: 'المحادثات', tabBarBadge: unread || undefined }} />
      <Tabs.Screen name="friends" options={{ title: 'الأصدقاء', tabBarBadge: requests || undefined }} />
      <Tabs.Screen name="camera" options={{ title: 'الكاميرا', tabBarStyle: { position: 'absolute' } }} />
      <Tabs.Screen name="market" options={{ title: 'السوق', href: owner ? undefined : null }} />
      <Tabs.Screen name="settings" options={{ title: 'الإعدادات' }} />
    </Tabs>
  );
}
