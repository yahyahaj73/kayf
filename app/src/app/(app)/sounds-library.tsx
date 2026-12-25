import { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Redirect, Stack, useFocusEffect } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { KayfMedia } from '@modules/kayf-media';
import { LibrarySound, soundsApi } from '@/api/endpoints';
import { useAuth } from '@/auth/AuthProvider';
import { cutAudio } from '@/chat/media/audio-cut';
import { Button } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { Screen } from '@/components/Screen';
import { confirm } from '@/lib/confirm';
import { PartPicker, pickAudioFile } from '@/sounds/SoundSheet';
import { uploadLibrarySound } from '@/sounds/transfer';
import { alignRight, colors, radius, spacing } from '@/theme';

const MAX_MS = 30_000;

/** «مكتبة الأصوات» in لوحة التحكم: the owner adds clips (≤ 30 s) every member can use. */
export default function SoundsLibrary() {
  const { state } = useAuth();
  const [list, setList] = useState<LibrarySound[] | null>(null);
  const [file, setFile] = useState<{ uri: string; title: string } | null>(null);
  const [clip, setClip] = useState<{ uri: string; mime: string; seconds: number } | null>(null);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setList((await soundsApi.list()).sounds);
    } catch {
      setList([]);
      setError('تعذّر تحميل المكتبة');
    }
  }, []);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  if (state.status !== 'signedIn' || state.user.role !== 'owner') return <Redirect href="/" />;

  async function pick() {
    setError('');
    try {
      const f = await pickAudioFile();
      if (f) setFile(f);
    } catch {
      setError('تعذّر فتح الملف');
    }
  }

  /** Cuts 30 s from the chosen place, as a small file every phone can play. */
  async function cut(startMs: number, totalMs: number) {
    if (!file) return;
    setBusy(true);
    try {
      const length = Math.min(MAX_MS, totalMs - startMs);
      const r = KayfMedia
        ? { ...(await KayfMedia.clipAudio(file.uri, startMs, length)), mime: 'audio/mp4' }
        : await cutAudio([file.uri], startMs, startMs + length);
      setTitle(file.title);
      setClip({ uri: r.uri, mime: r.mime, seconds: Math.min(30, r.durationMs / 1000) });
      setFile(null);
    } catch {
      setError('تعذّر قص الصوت، جرّب ملف ثاني');
      setFile(null);
    } finally {
      setBusy(false);
    }
  }

  async function add() {
    if (!clip || !title.trim()) return;
    setBusy(true);
    setError('');
    try {
      await uploadLibrarySound(clip.uri, clip.mime, title.trim().slice(0, 60), clip.seconds);
      setClip(null);
      await load();
    } catch {
      setError('تعذّر الرفع، حاول مرة ثانية');
    } finally {
      setBusy(false);
    }
  }

  async function remove(s: LibrarySound) {
    const ok = await confirm('حذف الصوت', `ينحذف «${s.title}» من المكتبة. القصص والفيديوهات القديمة ما تتأثر.`, [
      { label: 'حذف', value: 'yes', destructive: true },
    ]);
    if (!ok) return;
    await soundsApi.remove(s.id).catch(() => setError('تعذّر الحذف'));
    await load();
  }

  return (
    <Screen edges={['bottom']}>
      <Stack.Screen options={{ title: 'مكتبة الأصوات' }} />
      <Button title="إضافة صوت" icon="add" onPress={() => void pick()} />
      <Text style={styles.note}>لين 30 ثانية للصوت. ارفع بس الأصوات اللي لك حق مشاركتها.</Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {list === null ? (
        <ActivityIndicator color={colors.primaryLight} />
      ) : (
        <FlatList
          data={list}
          keyExtractor={(s) => s.id}
          contentContainerStyle={{ flexGrow: 1 }}
          ListEmptyComponent={<EmptyState icon="musical-notes-outline" title="المكتبة فاضية" />}
          renderItem={({ item }) => (
            <View style={styles.row}>
              <Ionicons name="musical-note" size={22} color={colors.primaryLight} />
              <Text style={styles.name} numberOfLines={1}>
                {item.title}
              </Text>
              <Text style={styles.time}>{Math.round(item.duration)} ث</Text>
              <Pressable onPress={() => void remove(item)} hitSlop={10} accessibilityLabel={`حذف ${item.title}`}>
                <Ionicons name="trash-outline" size={22} color={colors.danger} />
              </Pressable>
            </View>
          )}
        />
      )}
      <Modal
        visible={!!file || !!clip}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setFile(null);
          setClip(null);
        }}
      >
        <View style={styles.backdrop}>
          <View style={styles.card}>
            {busy ? <ActivityIndicator color={colors.primaryLight} size="large" /> : null}
            {file && !busy ? (
              <PartPicker
                sound={file}
                action="قص 30 ثانية من هنا"
                onBack={() => setFile(null)}
                onDone={(s, total) => void cut(s, total)}
              />
            ) : null}
            {clip && !busy ? (
              <View style={{ gap: spacing.md }}>
                <Text style={styles.title}>اسم الصوت</Text>
                <TextInput
                  value={title}
                  onChangeText={setTitle}
                  maxLength={60}
                  style={styles.input}
                  accessibilityLabel="اسم الصوت"
                />
                <Button title="رفع للمكتبة" icon="cloud-upload" onPress={() => void add()} />
                <Button title="إلغاء" variant="secondary" onPress={() => setClip(null)} />
              </View>
            ) : null}
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  note: { color: colors.textMuted, fontSize: 13, textAlign: 'center', marginVertical: spacing.sm },
  error: { color: colors.danger, fontSize: 14, textAlign: 'center', marginBottom: spacing.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  name: { flex: 1, color: colors.text, fontSize: 16, fontWeight: '600', textAlign: alignRight },
  time: { color: colors.textMuted, fontSize: 13 },
  backdrop: { flex: 1, justifyContent: 'center', padding: spacing.lg, backgroundColor: 'rgba(0,0,0,0.65)' },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md },
  title: { color: colors.text, fontSize: 17, fontWeight: '800', textAlign: 'center' },
  input: {
    color: colors.text,
    fontSize: 16,
    backgroundColor: colors.background,
    borderRadius: radius.md,
    padding: spacing.md,
    textAlign: 'right',
  },
});
