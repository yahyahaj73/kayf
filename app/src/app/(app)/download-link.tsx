import { useEffect, useState } from 'react';
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Redirect } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { notice } from '@/lib/confirm';
import { qrPng } from '@/lib/qr-png';
import { pictureUri, sharePicture, shareText, siteUrl } from '@/lib/share-link';
import { colors, radius, spacing } from '@/theme';

const FILE = 'Kayf-download-QR.png';

/** «رابط تحميل التطبيق» (owner): the link and its QR code. The page always has the published build. */
export default function DownloadLinkScreen() {
  const { state } = useAuth();
  const link = `${siteUrl()}/download`;
  const [uri, setUri] = useState<string | null>(null);
  useEffect(() => {
    pictureUri(qrPng(link), FILE)
      .then(setUri)
      .catch(() => undefined);
  }, [link]);

  if (state.user?.role !== 'owner') return <Redirect href="/" />;

  // Closing the share sheet isn't an error.
  const quietly = (run: Promise<unknown>) => void run.catch(() => undefined);

  return (
    <Screen edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.page}>
        <View style={styles.code}>
          {uri ? <Image source={{ uri }} style={styles.qr} accessibilityLabel="رمز QR لصفحة التحميل" /> : null}
        </View>
        <Text style={styles.link} selectable>
          {link}
        </Text>
        <Text style={styles.hint}>الرابط والرمز ثابتين. كل نسخة تنشرها تصير في الصفحة على طول.</Text>
        <Button
          title="إرسال الرابط"
          icon="share-social"
          onPress={() => quietly(shareText(`نزّل تطبيق كيف:\n${link}`))}
        />
        <Button
          title="نسخ الرابط"
          icon="copy-outline"
          variant="secondary"
          onPress={() => quietly(Clipboard.setStringAsync(link).then(() => notice('تم نسخ الرابط')))}
        />
        <Button
          title="حفظ الرمز أو طباعته"
          icon="qr-code"
          variant="secondary"
          disabled={!uri}
          onPress={() => uri && quietly(sharePicture(uri, FILE))}
        />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { gap: spacing.md, paddingVertical: spacing.lg },
  code: { alignSelf: 'center', backgroundColor: '#fff', borderRadius: radius.lg, padding: spacing.sm },
  qr: { width: 240, height: 240 },
  link: { color: colors.primaryLight, fontSize: 16, textAlign: 'center', writingDirection: 'ltr' },
  hint: { color: colors.textMuted, fontSize: 14, textAlign: 'center', lineHeight: 22 },
});
