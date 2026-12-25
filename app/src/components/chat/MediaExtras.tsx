import { useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { KayfMedia } from '@modules/kayf-media';
import type { MediaExtras } from '@/api/endpoints';
import { useSounds } from '@/chat/ChatProvider';
import { Sheet } from '@/components/Sheet';
import { cleanLink, linkHost } from '@/editor/link';
import { confirm, notice } from '@/lib/confirm';
import { setNextSound } from '@/sounds/store';
import { radius, spacing } from '@/theme';

/** Opens a link after showing where it really goes. */
export async function openLink(link: string) {
  // Checked again here: the message came from somebody else's phone.
  const safe = cleanLink(link);
  if (!safe) return;
  const ok = await confirm('فتح الرابط', safe, [{ label: 'فتح', value: 'yes' }]);
  if (ok) await Linking.openURL(safe).catch(() => undefined);
}

function say(text: string) {
  notice(text);
}

/** «🎵 sound» and «🔗 link» chips on a story / photo / video. `uri` = the file on this phone. */
export function ExtrasChips({
  extras,
  uri,
  onOpen,
  onClose,
}: {
  extras: MediaExtras;
  uri: string | null;
  /** A sheet or question is open: pause the story. */
  onOpen?: () => void;
  onClose?: () => void;
}) {
  const store = useSounds();
  const [sheet, setSheet] = useState(false);
  const { sound, link } = extras;
  if (!sound && !link) return null;
  // A sound that isn't from the library is taken out of the video itself (phones only).
  const canTake = !!sound && (!!sound.id || (!!uri && !!KayfMedia));

  async function use(what: string) {
    if (!sound) return;
    try {
      let file: { uri: string; seconds: number };
      if (sound.id) file = { uri: await store!.uriOf({ id: sound.id }), seconds: 0 };
      else {
        const r = await KayfMedia!.clipAudio(uri!, 0, 60_000);
        file = { uri: r.uri, seconds: r.durationMs / 1000 };
      }
      if (what === 'save') {
        await store?.save({ title: sound.title, id: sound.id, uri: file.uri, seconds: file.seconds });
        say('انحفظ في مفضلتي');
      } else {
        setNextSound({ title: sound.title, uri: file.uri, startMs: 0, id: sound.id });
        router.dismissTo('/camera');
      }
    } catch {
      say('تعذّر أخذ الصوت');
    } finally {
      onClose?.();
    }
  }

  return (
    <View style={styles.row} pointerEvents="box-none">
      {sound ? (
        <Pressable
          style={styles.chip}
          disabled={!canTake}
          onPress={() => {
            onOpen?.();
            setSheet(true);
          }}
          accessibilityLabel={`الصوت: ${sound.title}`}
        >
          <Text style={styles.text} numberOfLines={1}>
            🎵 {sound.title}
          </Text>
        </Pressable>
      ) : null}
      {link ? (
        <Pressable
          style={styles.chip}
          onPress={() => {
            onOpen?.();
            void openLink(link).finally(() => onClose?.());
          }}
          accessibilityRole="link"
          accessibilityLabel={`رابط ${linkHost(link)}`}
        >
          <Text style={styles.text} numberOfLines={1}>
            🔗 {linkHost(link)}
          </Text>
        </Pressable>
      ) : null}
      <Sheet
        visible={sheet}
        title={sound?.title}
        options={[
          { key: 'save', label: 'حفظ في المفضلة', icon: 'heart-outline' },
          ...(Platform.OS === 'web'
            ? []
            : [{ key: 'use', label: 'استخدم هذا الصوت', icon: 'musical-notes-outline' as const }]),
        ]}
        onPick={(k) => void use(k)}
        onClose={() => {
          setSheet(false);
          onClose?.();
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'center', gap: spacing.sm, flexWrap: 'wrap', padding: spacing.sm },
  chip: {
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    maxWidth: 260,
  },
  text: { color: '#fff', fontSize: 14, fontWeight: '700' },
});
