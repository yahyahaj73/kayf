import { ScrollView } from 'react-native';
import { Redirect, Stack, useLocalSearchParams } from 'expo-router';
import { useAuth } from '@/auth/AuthProvider';
import { CallsUsage } from '@/components/admin/CallsUsage';
import { ServerBackup } from '@/components/admin/ServerBackup';
import { StorageUsage } from '@/components/admin/StorageUsage';
import { Screen } from '@/components/Screen';
import { spacing } from '@/theme';

const TOOLS = {
  backup: { title: 'النسخة الاحتياطية', Body: ServerBackup },
  storage: { title: 'تخزين الوسائط', Body: StorageUsage },
  calls: { title: 'استهلاك المكالمات', Body: CallsUsage },
};

/** The owner's tools, one per screen (rows in his part of Settings). */
export default function OwnerTool() {
  const { tool } = useLocalSearchParams<{ tool: string }>();
  const { state } = useAuth();
  const t = TOOLS[tool as keyof typeof TOOLS];
  if (!t || state.user?.role !== 'owner') return <Redirect href="/" />;
  return (
    <Screen edges={['bottom']}>
      <Stack.Screen options={{ title: t.title }} />
      <ScrollView contentContainerStyle={{ paddingTop: spacing.md }} keyboardShouldPersistTaps="handled">
        <t.Body />
      </ScrollView>
    </Screen>
  );
}
