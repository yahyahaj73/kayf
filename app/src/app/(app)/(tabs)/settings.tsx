import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { AboutRow } from '@/accounts/HiddenAccounts';
import { adminApi } from '@/api/endpoints';
import { useAuth } from '@/auth/AuthProvider';
import { SAVED_NAME } from '@/chat/kinds';
import { VerifiedName } from '@/components/VerifiedName';
import { Avatar } from '@/components/Avatar';
import { Button } from '@/components/Button';
import { ListRow, Section } from '@/components/ListRow';
import { Screen } from '@/components/Screen';
import { TabHeader } from '@/components/TabHeader';
import { confirm } from '@/lib/confirm';
import { installedVersionName } from '@/updates/useAppUpdate';
import { colors, radius, spacing } from '@/theme';

const SOON = 'قريباً';

export default function SettingsScreen() {
  const { state, logout } = useAuth();
  const user = state.status === 'signedIn' ? state.user : null;
  const isOwner = user?.role === 'owner';
  const [pending, setPending] = useState(0);

  useFocusEffect(
    useCallback(() => {
      if (!isOwner) return;
      adminApi
        .stats()
        .then((s) => setPending(s.pending))
        .catch(() => undefined);
    }, [isOwner]),
  );

  async function onLogout() {
    const choice = await confirm('تسجيل الخروج', 'متأكد تبي تسجّل خروج؟', [
      { label: 'تسجيل الخروج', value: 'yes', destructive: true },
    ]);
    if (choice === 'yes') await logout();
  }

  if (!user) return null;

  return (
    <Screen edges={['top']}>
      <ScrollView showsVerticalScrollIndicator={false}>
        <TabHeader title="الإعدادات" />

        <View style={styles.profile}>
          <Avatar name={user.displayName} size={72} id={user.id} v={user.avatarV} color={user.color} />
          <View style={{ flex: 1 }}>
            <VerifiedName name={user.displayName} badge={user.badge} style={styles.name} size={20} moving />
            <Text style={styles.username}>@{user.username}</Text>
          </View>
        </View>

        <Section>
          <ListRow
            title="الحساب"
            subtitle="الاسم، النبذة، اسم المستخدم"
            icon="person-circle"
            onPress={() => router.push('/account')}
          />
        </Section>

        <Section>
          <ListRow
            title={SAVED_NAME}
            subtitle="محادثة لك وحدك"
            icon="bookmark"
            onPress={() => router.push(`/chat/${user.id}`)}
          />
        </Section>

        {isOwner && (
          <Section>
            <ListRow
              title="لوحة التحكم"
              subtitle="الأعضاء والبحث عنهم"
              icon="shield-checkmark"
              iconColor={colors.warning}
              badge={pending}
              onPress={() => router.push('/admin')}
            />
            <ListRow
              title="تحديثات التطبيق"
              subtitle="نشر النسخ الجديدة للأعضاء"
              icon="cloud-upload"
              iconColor={colors.warning}
              onPress={() => router.push('/app-updates')}
            />
            <ListRow
              title="رابط تحميل التطبيق"
              subtitle="رابط وQR ترسله أو تطبعه"
              icon="qr-code"
              iconColor={colors.warning}
              onPress={() => router.push('/download-link')}
            />
            <ListRow
              title="النسخة الاحتياطية"
              subtitle="نسخة مشفّرة من السيرفر كامل"
              icon="shield"
              iconColor={colors.warning}
              onPress={() => router.push('/owner/backup')}
            />
            <ListRow
              title="الملصقات والإيموجي"
              subtitle="حزمك اللي تطلع للأعضاء كاقتراحات"
              icon="happy"
              iconColor={colors.warning}
              onPress={() => router.push('/sticker-library')}
            />
            <ListRow
              title="مكتبة الأصوات"
              subtitle="اللي تضيفه يطلع لكل الأعضاء"
              icon="musical-notes"
              iconColor={colors.warning}
              onPress={() => router.push('/sounds-library')}
            />
            <ListRow
              title="تخزين الوسائط"
              subtitle="مساحة السيرفر وتفضيتها"
              icon="server"
              iconColor={colors.warning}
              onPress={() => router.push('/owner/storage')}
            />
            <ListRow
              title="استهلاك المكالمات"
              subtitle="من الحد المجاني هذا الشهر"
              icon="call"
              iconColor={colors.warning}
              onPress={() => router.push('/owner/calls')}
            />
          </Section>
        )}

        <Section>
          <ListRow title="الخصوصية والأمان" icon="lock-closed" onPress={() => router.push('/security')} />
          <ListRow title="الأجهزة" icon="phone-portrait" onPress={() => router.push('/sessions')} />
          <ListRow title="المظهر" icon="color-palette" subtitle={SOON} />
          <ListRow title="اللغة" icon="globe" subtitle="العربية" />
        </Section>

        <Section>
          <ListRow
            title="إعدادات المحادثة"
            icon="chatbox-ellipses"
            subtitle="الخلفية"
            onPress={() => router.push('/chat-settings')}
          />
          <ListRow title="الملفات والوسائط" icon="images" subtitle={SOON} />
        </Section>

        <Section>
          <ListRow title="المساعدة والدعم" icon="headset" subtitle="تواصل مع المالك" />
          <AboutRow version={installedVersionName() || 'ويب'} />
        </Section>

        <Button title="تسجيل الخروج" icon="log-out-outline" variant="danger" onPress={onLogout} style={styles.logout} />
        {/* The owner's account can't be deleted (the panel would be gone). */}
        {!isOwner && (
          <Pressable
            onPress={() => router.push('/delete-account')}
            style={styles.deleteAccount}
            accessibilityRole="button"
          >
            <Text style={styles.deleteText}>حذف حسابي</Text>
          </Pressable>
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  profile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  name: { color: colors.text, fontSize: 20, fontWeight: '700' },
  username: { color: colors.textMuted, fontSize: 15, marginTop: 4, writingDirection: 'ltr' },
  logout: { marginTop: spacing.sm },
  deleteAccount: { alignSelf: 'center', padding: spacing.md, marginBottom: spacing.xl },
  deleteText: { color: colors.danger, fontSize: 15, fontWeight: '600' },
});
