import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Redirect, Stack, useFocusEffect } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ApiError } from '@/api/client';
import { libraryApi, LibraryPack } from '@/api/endpoints';
import { useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { Screen } from '@/components/Screen';
import { confirm } from '@/lib/confirm';
import { useKeyboardInset } from '@/lib/useKeyboardInset';
import { StickerView } from '@/stickers/StickerView';
import { alignRight, colors, radius, spacing } from '@/theme';

const PROBLEM: Record<string, string> = {
  NOT_A_PACK_LINK: 'هذا مو رابط حزمة. لازم يكون t.me/addstickers/… أو t.me/addemoji/…',
  PACK_NOT_FOUND: 'ما لقينا الحزمة، تأكد من الرابط',
  STICKERS_OFF: 'جلب الحزم من تلجرام مو مفعّل للحين',
  TELEGRAM_UNAVAILABLE: 'تلجرام ما يرد الحين، حاول بعد شوي',
  PACK_TOO_LARGE: 'الحزمة كبيرة جداً (الحد 40 ميجا)',
  STORAGE_FULL: 'السيرفر ما فيه مساحة لحزمة جديدة',
  RATE_LIMITED: 'أضفت حزم كثيرة، انتظر ساعة وحاول',
};
const why = (e: unknown) => PROBLEM[e instanceof ApiError ? e.code : ''] ?? 'ما ضبطت، تأكد من الإنترنت وحاول مرة ثانية';
const mb = (n: number) => `${(n / 1048576).toFixed(1)} ميجا`;

/** «الملصقات والإيموجي»: the owner's packs; members get them as «اقتراحات شات كيف». */
export default function StickerLibrary() {
  const { state } = useAuth();
  const keyboard = useKeyboardInset();
  const [list, setList] = useState<LibraryPack[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Adding (no name) or renaming (its name).
  const [form, setForm] = useState<{ name?: string; link: string; label: string } | null>(null);

  useFocusEffect(
    useCallback(() => {
      libraryApi
        .list()
        .then((r) => setList(r.packs))
        .catch(() => {
          setList((l) => l ?? []);
          setError('تعذّر تحميل المكتبة');
        });
    }, []),
  );

  if (state.status !== 'signedIn' || state.user.role !== 'owner') return <Redirect href="/" />;

  async function run(work: () => Promise<{ packs: LibraryPack[] }>) {
    setBusy(true);
    setError('');
    try {
      setList((await work()).packs);
      return true;
    } catch (e) {
      setError(why(e));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!form) return;
    const { name, link, label } = form;
    const ok = await run(() =>
      name ? libraryApi.change(name, { label: label.trim() }) : libraryApi.import(link.trim(), label.trim()),
    );
    if (ok) setForm(null);
  }

  async function withdraw(p: LibraryPack) {
    const ok = await confirm(
      `سحب «${p.label || p.title}»؟`,
      'تختفي عند كل الأعضاء، وحتى من الرسائل القديمة (يطلع مكانها إيموجي عادي). تقدر ترفعها من جديد بعدين، لكن الرسائل القديمة ما ترجع.',
      [{ label: 'سحب الحزمة', value: 'yes', destructive: true }],
    );
    if (ok) await run(() => libraryApi.withdraw(p.name));
  }

  const shown = list?.filter((p) => !p.withdrawn) ?? [];
  function move(p: LibraryPack, by: number) {
    const names = shown.map((x) => x.name);
    const at = names.indexOf(p.name);
    // Over its neighbour of the same kind (stickers and emoji are apart for members).
    let to = at + by;
    while (shown[to] && shown[to]!.emoji !== p.emoji) to += by;
    if (!shown[to]) return;
    names.splice(at, 1);
    names.splice(to, 0, p.name);
    void run(() => libraryApi.order(names));
  }

  const section = (title: string, packs: LibraryPack[]) =>
    packs.length ? (
      <View style={{ gap: spacing.sm }}>
        <Text style={styles.heading}>{title}</Text>
        {packs.map((p, i) => (
          <View key={p.name} style={styles.card}>
            <View style={styles.line}>
              <View style={{ flex: 1 }}>
                <Text style={styles.name} numberOfLines={1}>
                  شات كيف{p.label ? ` · ${p.label}` : ''}
                </Text>
                <Text style={styles.sub} numberOfLines={1}>
                  {p.count} · {mb(p.bytes)} · عند {p.users} عضو
                </Text>
              </View>
              <Text style={styles.sub}>{p.published ? 'ظاهرة' : 'مخفية'}</Text>
              <Switch
                value={p.published}
                disabled={busy}
                onValueChange={(published) => void run(() => libraryApi.change(p.name, { published }))}
                trackColor={{ true: colors.primary, false: colors.surfaceRaised }}
                accessibilityLabel={`إظهار ${p.label || p.title} للأعضاء`}
              />
            </View>
            <View style={styles.preview}>
              {p.preview.slice(0, 6).map((s) => (
                <StickerView key={s.id} s={s} size={44} still />
              ))}
            </View>
            <Text style={styles.source} numberOfLines={1}>
              عندك في تلجرام: {p.title}
            </Text>
            <View style={styles.line}>
              <Icon
                icon="pencil"
                label="تغيير الاسم"
                onPress={() => setForm({ name: p.name, link: p.link, label: p.label })}
              />
              <Icon icon="arrow-up" label="تقديم" onPress={() => move(p, -1)} off={busy || i === 0} />
              <Icon icon="arrow-down" label="تأخير" onPress={() => move(p, 1)} off={busy || i === packs.length - 1} />
              <View style={{ flex: 1 }} />
              <Pressable onPress={() => void withdraw(p)} hitSlop={8} disabled={busy} accessibilityRole="button">
                <Text style={styles.withdraw}>سحب الحزمة</Text>
              </Pressable>
            </View>
          </View>
        ))}
      </View>
    ) : null;

  return (
    <Screen edges={['bottom']}>
      <Stack.Screen options={{ title: 'الملصقات والإيموجي' }} />
      <Button title="إضافة حزمة" icon="add" onPress={() => setForm({ link: '', label: '' })} />
      <Text style={styles.note}>الحزمة الجديدة مخفية لين تفتحها. الأعضاء يشوفونها كاقتراح وياخذون اللي يبونه.</Text>
      {error && !form ? <Text style={styles.error}>{error}</Text> : null}
      {list === null ? (
        <ActivityIndicator color={colors.primaryLight} />
      ) : shown.length ? (
        <ScrollView contentContainerStyle={{ gap: spacing.md, paddingBottom: spacing.xl }}>
          {section(
            'إيموجي مميز',
            shown.filter((p) => p.emoji),
          )}
          {section(
            'ملصقات',
            shown.filter((p) => !p.emoji),
          )}
        </ScrollView>
      ) : (
        <EmptyState icon="happy-outline" title="ما فيه حزم للحين" />
      )}

      <Modal visible={!!form} transparent animationType="fade" onRequestClose={() => setForm(null)}>
        <View style={[styles.backdrop, { paddingBottom: spacing.lg + keyboard }]}>
          <View style={styles.dialog}>
            <Text style={styles.title}>{form?.name ? 'اسم الحزمة' : 'إضافة حزمة'}</Text>
            {form && !form.name ? (
              <>
                <Text style={styles.note}>من تلجرام: افتح الحزمة ← مشاركة ← نسخ الرابط، والصقه هنا.</Text>
                <View style={styles.line}>
                  <TextInput
                    value={form.link}
                    onChangeText={(link) => setForm({ ...form, link })}
                    placeholder="t.me/addemoji/…"
                    placeholderTextColor={colors.textFaint}
                    autoCapitalize="none"
                    autoCorrect={false}
                    style={[styles.input, styles.ltr]}
                    accessibilityLabel="رابط الحزمة"
                  />
                  <Pressable
                    onPress={() => void Clipboard.getStringAsync().then((link) => setForm((f) => f && { ...f, link }))}
                    hitSlop={8}
                    accessibilityRole="button"
                  >
                    <Text style={styles.paste}>لصق</Text>
                  </Pressable>
                </View>
              </>
            ) : null}
            <TextInput
              value={form?.label ?? ''}
              onChangeText={(label) => setForm((f) => f && { ...f, label })}
              placeholder="اسم قصير، مثل: قلوب"
              placeholderTextColor={colors.textFaint}
              maxLength={30}
              style={[styles.input, { flex: undefined }]}
              accessibilityLabel="الاسم القصير"
            />
            <Text style={styles.sub}>يطلع للأعضاء: شات كيف{form?.label.trim() ? ` · ${form.label.trim()}` : ''}</Text>
            {error ? <Text style={styles.error}>{error}</Text> : null}
            <Button
              title={busy ? 'لحظة، نجيبها من تلجرام…' : form?.name ? 'حفظ' : 'إضافة'}
              onPress={() => void save()}
              disabled={busy || (!form?.name && !form?.link.trim())}
            />
            <Button title="إلغاء" variant="secondary" onPress={() => setForm(null)} disabled={busy} />
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

function Icon({
  icon,
  label,
  onPress,
  off,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
  off?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      style={[styles.icon, off && { opacity: 0.3 }]}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Ionicons name={icon} size={20} color={colors.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  note: { color: colors.textMuted, fontSize: 13, textAlign: 'center', marginVertical: spacing.sm, lineHeight: 20 },
  error: { color: colors.danger, fontSize: 14, textAlign: 'center' },
  heading: { color: colors.text, fontSize: 16, fontWeight: '800', textAlign: alignRight },
  card: { backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.md, gap: spacing.sm },
  line: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  name: { color: colors.text, fontSize: 16, fontWeight: '700', textAlign: alignRight },
  sub: { color: colors.textMuted, fontSize: 13, textAlign: alignRight },
  source: { color: colors.textFaint, fontSize: 12, textAlign: alignRight },
  preview: { flexDirection: 'row', justifyContent: 'space-between' },
  icon: {
    width: 40,
    height: 36,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  withdraw: { color: colors.danger, fontSize: 14, fontWeight: '700' },
  backdrop: { flex: 1, justifyContent: 'center', padding: spacing.lg, backgroundColor: 'rgba(0,0,0,0.65)' },
  dialog: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm },
  title: { color: colors.text, fontSize: 18, fontWeight: '800', textAlign: 'center' },
  input: {
    flex: 1,
    color: colors.text,
    fontSize: 16,
    backgroundColor: colors.background,
    borderRadius: radius.md,
    padding: spacing.md,
    textAlign: 'right',
  },
  ltr: { textAlign: 'left', writingDirection: 'ltr' },
  paste: { color: colors.primaryLight, fontSize: 15, fontWeight: '700', padding: 6 },
});
