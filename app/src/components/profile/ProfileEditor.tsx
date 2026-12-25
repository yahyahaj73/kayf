import { useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { ApiError, SelfUser } from '@/api/client';
import { profileApi } from '@/api/endpoints';
import { Avatar } from '@/components/Avatar';
import { Sheet } from '@/components/Sheet';
import { errorMessage } from '@/i18n/errors';
import { PROFILE_COLORS, profileColor } from '@/profile/colors';
import { pickProfileImage } from '@/profile/pick';
import { PhotoKind, uploadPhoto } from '@/profile/photos';
import { useProfilePhoto } from '@/profile/useProfilePhoto';
import { alignRight, colors, radius, spacing } from '@/theme';

/**
 * Top of «الحساب»: cover + photo (tap to change / remove; saved at once) and
 * the profile colour (saved at once). Who sees the photo and the cover is in
 * «الخصوصية».
 */
export function ProfileEditor({ me, onChange }: { me: SelfUser; onChange: (u: SelfUser) => void }) {
  const [sheet, setSheet] = useState<PhotoKind | null>(null);
  const [busy, setBusy] = useState<PhotoKind | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cover = useProfilePhoto(me.id, 'cover', me.coverV);
  const c = profileColor(me.color);

  async function choose(kind: PhotoKind) {
    setError(null);
    try {
      const uri = await pickProfileImage(kind);
      if (!uri) return;
      setBusy(kind);
      const v = await uploadPhoto(kind, uri);
      onChange({ ...me, [kind === 'avatar' ? 'avatarV' : 'coverV']: v });
    } catch (e) {
      setError(errorMessage(e instanceof ApiError ? e.code : undefined));
    } finally {
      setBusy(null);
    }
  }

  async function remove(kind: PhotoKind) {
    setBusy(kind);
    try {
      await profileApi.removePhoto(kind);
      onChange({ ...me, [kind === 'avatar' ? 'avatarV' : 'coverV']: null });
    } catch (e) {
      setError(errorMessage(e instanceof ApiError ? e.code : undefined));
    } finally {
      setBusy(null);
    }
  }

  async function pickColor(key: string) {
    const before = me.color;
    onChange({ ...me, color: key });
    try {
      await profileApi.settings({ color: key });
    } catch {
      onChange({ ...me, color: before });
    }
  }

  const has = sheet === 'avatar' ? !!me.avatarV : !!me.coverV;
  return (
    <View style={styles.wrap}>
      <Pressable onPress={() => setSheet('cover')} accessibilityLabel="الغلاف" style={styles.coverBox}>
        {cover ? (
          <Image source={{ uri: cover }} style={StyleSheet.absoluteFill} resizeMode="cover" />
        ) : (
          <LinearGradient
            colors={c.colors}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
        )}
        <View style={styles.coverHint}>
          {busy === 'cover' ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Ionicons name="image-outline" size={18} color="#fff" />
          )}
          <Text style={styles.coverHintText}>الغلاف</Text>
        </View>
      </Pressable>
      <Pressable onPress={() => setSheet('avatar')} style={styles.avatar} accessibilityLabel="صورة الملف الشخصي">
        <Avatar name={me.displayName} size={96} id={me.id} v={me.avatarV} color={me.color} />
        <View style={styles.cam}>
          {busy === 'avatar' ? (
            <ActivityIndicator color="#fff" size="small" />
          ) : (
            <Ionicons name="camera" size={16} color="#fff" />
          )}
        </View>
      </Pressable>
      {error ? <Text style={styles.error}>{error}</Text> : null}

      <Text style={styles.label}>لون الملف الشخصي</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.colors}>
        {PROFILE_COLORS.map((p) => {
          const on = p.key === c.key;
          return (
            <Pressable
              key={p.key}
              onPress={() => void pickColor(p.key)}
              accessibilityLabel={`لون ${p.key}`}
              accessibilityState={{ selected: on }}
              style={[styles.ring, on && styles.ringOn]}
            >
              <LinearGradient colors={p.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.dot}>
                {on && <Ionicons name="checkmark" size={18} color="#fff" />}
              </LinearGradient>
            </Pressable>
          );
        })}
      </ScrollView>

      <Sheet
        visible={!!sheet}
        title={sheet === 'avatar' ? 'صورة الملف الشخصي' : 'الغلاف'}
        options={[
          { key: 'pick', label: has ? 'تغيير' : 'اختيار صورة', icon: 'images' },
          ...(has ? [{ key: 'remove', label: 'حذف', icon: 'trash' as const, danger: true }] : []),
        ]}
        onPick={(k) => {
          const kind = sheet!;
          setSheet(null);
          if (k === 'pick') void choose(kind);
          else void remove(kind);
        }}
        onClose={() => setSheet(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: spacing.sm },
  coverBox: { height: 130, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: colors.surface },
  coverHint: {
    position: 'absolute',
    top: spacing.sm,
    start: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(0,0,0,0.4)',
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
  },
  coverHintText: { color: '#fff', fontSize: 13 },
  avatar: {
    alignSelf: 'center',
    marginTop: -48,
    borderWidth: 4,
    borderColor: colors.background,
    borderRadius: 52,
  },
  cam: {
    position: 'absolute',
    bottom: 2,
    end: 2,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.background,
  },
  error: { color: colors.danger, textAlign: 'center', marginTop: spacing.xs },
  label: { color: colors.primaryLight, fontSize: 14, fontWeight: '700', textAlign: alignRight, marginTop: spacing.md },
  colors: { gap: spacing.sm, paddingVertical: spacing.sm },
  ring: { padding: 3, borderRadius: 24, borderWidth: 2, borderColor: 'transparent' },
  ringOn: { borderColor: colors.text },
  dot: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
});
