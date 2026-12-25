import { useCallback, useEffect, useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Stack, useFocusEffect } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { ApiError } from '@/api/client';
import { useChatEngine } from '@/chat/ChatProvider';
import { backupInfo } from '@/chat/engine/backup';
import { bytesOf } from '@/chat/media/pick';
import { Button } from '@/components/Button';
import { FormError } from '@/components/FormError';
import { Screen } from '@/components/Screen';
import { TextField } from '@/components/TextField';
import { errorMessage } from '@/i18n/errors';
import { confirm } from '@/lib/confirm';
import { alignRight, colors, radius, spacing } from '@/theme';

const mb = (b: number) =>
  b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} ميجا` : `${Math.max(1, Math.round(b / 1024))} كيلو`;
const when = (d: string | number) =>
  new Date(d).toLocaleString('ar', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: 'numeric',
    minute: '2-digit',
  });

/**
 * «النسخ الاحتياطي»: an encrypted copy of my chats, settings and «ذكرياتي» on the
 * server (daily) and as a file I keep; restore on a new phone with the password.
 */
export default function BackupScreen() {
  const engine = useChatEngine();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [server, setServer] = useState<{ size: number; updatedAt: string } | null>(null);
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [restorePw, setRestorePw] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const load = useCallback(async () => {
    setEnabled((await engine?.backup?.enabled()) ?? false);
    setServer(await backupInfo());
  }, [engine]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  useEffect(() => setError(null), [pw, pw2, restorePw]);

  async function run(label: string, fn: () => Promise<string | void>) {
    setBusy(label);
    setError(null);
    setDone(null);
    try {
      const msg = await fn();
      if (msg) setDone(msg);
      await load();
    } catch (e) {
      const code = e instanceof ApiError ? e.code : undefined;
      setError(
        code === 'BAD_BACKUP_PASSWORD'
          ? 'كلمة مرور النسخة غير صحيحة'
          : code === 'BAD_BACKUP'
            ? 'هذا الملف مب نسخة احتياطية من «كيف»'
            : code === 'NO_BACKUP'
              ? 'ما فيه نسخة على الخادم'
              : code === 'BACKUP_TOO_LARGE'
                ? 'النسخة أكبر من 50 ميجا (قلّل ذكرياتي)'
                : errorMessage(code),
      );
    } finally {
      setBusy(null);
    }
  }

  const turnOn = () =>
    run('on', async () => {
      if (pw.length < 8) throw new ApiError(400, 'PASSWORD_TOO_SHORT');
      if (pw !== pw2) throw new ApiError(400, 'PASSWORDS_DIFFER');
      await engine!.backup.setPassword(pw);
      setPw('');
      setPw2('');
      await engine!.backup.upload();
      return 'تم إنشاء النسخة الاحتياطية';
    });

  const saveFile = () =>
    run('file', async () => {
      const blob = await engine!.backup.build();
      const name = `kayf-backup-${new Date().toISOString().slice(0, 10)}.kayf`;
      if (Platform.OS === 'web') {
        const url = URL.createObjectURL(new Blob([blob as BlobPart], { type: 'application/octet-stream' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
      } else {
        const f = new File(Paths.cache, name);
        if (f.exists) f.delete();
        f.create();
        await f.write(blob);
        await Sharing.shareAsync(f.uri, { mimeType: 'application/octet-stream', dialogTitle: 'حفظ النسخة الاحتياطية' });
      }
    });

  const restore = (from: 'server' | 'file') =>
    run(from, async () => {
      if (!restorePw) throw new ApiError(400, 'BAD_BACKUP_PASSWORD');
      let blob: Uint8Array;
      if (from === 'server') blob = await engine!.backup.download();
      else {
        const r = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, multiple: false });
        const a = r.canceled ? null : r.assets[0];
        if (!a) return;
        blob = await bytesOf(a.uri, (a as { file?: Blob }).file ?? null);
      }
      const res = await engine!.backup.restore(blob, restorePw);
      await engine!.privateStories.load();
      setRestorePw('');
      return `تمت الاستعادة: ${res.chats} محادثة (نسخة ${when(res.at)})`;
    });

  async function turnOff() {
    const ok = await confirm('إيقاف النسخ الاحتياطي', 'تنحذف النسخة اللي على الخادم.', [
      { label: 'إيقاف', value: 'yes', destructive: true },
    ]);
    if (ok === 'yes') await run('off', () => engine!.backup.disable());
  }

  if (!engine?.backup) return <Screen>{null}</Screen>;
  return (
    <Screen edges={['bottom']}>
      <Stack.Screen options={{ title: 'النسخ الاحتياطي' }} />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Text style={styles.intro}>
          نسخة مشفّرة من محادثاتك وإعداداتك و«ذكرياتي»، تنحفظ على الخادم كل يوم. ما يقدر أحد يفتحها غيرك، ولا حتى الخادم،
          لأن مفتاحها من كلمة المرور اللي تختارها. الصور والملفات داخل المحادثات ما تدخل فيها.
        </Text>

        {server && (
          <View style={styles.card}>
            <Text style={styles.label}>آخر نسخة على الخادم</Text>
            <Text style={styles.value}>{when(server.updatedAt)}</Text>
            <Text style={styles.muted}>{mb(server.size)}</Text>
          </View>
        )}

        {enabled ? (
          <View style={styles.card}>
            <Button
              title="نسخ احتياطي الآن"
              icon="cloud-upload-outline"
              loading={busy === 'now'}
              onPress={() =>
                void run('now', async () => {
                  await engine.backup.upload();
                  return 'تم النسخ الاحتياطي';
                })
              }
            />
            <Button
              title="حفظ ملف النسخة"
              icon="download-outline"
              variant="secondary"
              loading={busy === 'file'}
              onPress={saveFile}
            />
            <Button
              title="إيقاف النسخ الاحتياطي"
              variant="ghost"
              loading={busy === 'off'}
              onPress={() => void turnOff()}
            />
          </View>
        ) : enabled === false ? (
          <View style={styles.card}>
            <Text style={styles.label}>كلمة مرور النسخة (8 أحرف أو أكثر)</Text>
            <TextField icon="key" placeholder="كلمة المرور" value={pw} onChangeText={setPw} secure />
            <TextField icon="key" placeholder="تأكيد كلمة المرور" value={pw2} onChangeText={setPw2} secure />
            <Text style={styles.warn}>إذا نسيتها، ما فيه أي طريقة لفتح النسخة.</Text>
            <Button title="تشغيل النسخ الاحتياطي" icon="shield-checkmark" loading={busy === 'on'} onPress={turnOn} />
          </View>
        ) : null}

        <View style={styles.card}>
          <Text style={styles.label}>استعادة</Text>
          <TextField icon="key" placeholder="كلمة مرور النسخة" value={restorePw} onChangeText={setRestorePw} secure />
          <Button
            title="استعادة من الخادم"
            icon="cloud-download-outline"
            variant="secondary"
            loading={busy === 'server'}
            disabled={!server}
            onPress={() => void restore('server')}
          />
          <Button
            title="استعادة من ملف"
            icon="document-outline"
            variant="ghost"
            loading={busy === 'file-r'}
            onPress={() => void restore('file')}
          />
        </View>

        <FormError message={error} />
        {done ? <Text style={styles.done}>{done}</Text> : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { padding: spacing.md, gap: spacing.md, paddingBottom: spacing.xl },
  intro: { color: colors.textMuted, fontSize: 14, textAlign: alignRight, lineHeight: 22 },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
  label: { color: colors.primaryLight, fontSize: 14, fontWeight: '700', textAlign: alignRight },
  value: { color: colors.text, fontSize: 16, textAlign: alignRight },
  muted: { color: colors.textMuted, fontSize: 13, textAlign: alignRight },
  warn: { color: colors.danger, fontSize: 13, textAlign: alignRight },
  done: { color: colors.success, fontSize: 15, textAlign: 'center' },
});
