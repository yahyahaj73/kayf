import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { onColor, TextLook } from '@/editor/types';
import { useKeyboardInset } from '@/lib/useKeyboardInset';
import { ColorRow } from './ColorRow';

export interface TextValue {
  text: string;
  color: string;
  look: TextLook;
}
const LOOKS: TextLook[] = ['plain', 'box', 'soft'];

/** «العنوان»: write over the dimmed picture; colour and background. */
export function TextTool({ value, onDone }: { value: TextValue; onDone: (v: TextValue) => void }) {
  const [v, setV] = useState(value);
  const keyboard = useKeyboardInset();
  const done = () => onDone({ ...v, text: v.text.trim() });
  return (
    <SafeAreaView style={styles.root}>
      <KeyboardAvoidingView
        style={{ flex: 1, paddingBottom: keyboard }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.top}>
          <Pressable onPress={done} hitSlop={10} accessibilityRole="button">
            <Text style={styles.done}>تم</Text>
          </Pressable>
          <Pressable
            onPress={() => setV({ ...v, look: LOOKS[(LOOKS.indexOf(v.look) + 1) % LOOKS.length]! })}
            style={styles.look}
            accessibilityLabel="خلفية النص"
          >
            <Ionicons name="text" size={22} color="#fff" />
          </Pressable>
        </View>
        <Pressable style={styles.middle} onPress={done} accessible={false}>
          <TextInput
            autoFocus
            multiline
            maxLength={200}
            value={v.text}
            onChangeText={(text) => setV({ ...v, text })}
            placeholder="اكتب…"
            placeholderTextColor="rgba(255,255,255,0.5)"
            style={[
              styles.input,
              v.look === 'box'
                ? { color: onColor(v.color), backgroundColor: v.color }
                : { color: v.color, backgroundColor: v.look === 'soft' ? 'rgba(0,0,0,0.45)' : 'transparent' },
            ]}
            accessibilityLabel="نص العنوان"
          />
        </Pressable>
        <ColorRow value={v.color} onPick={(color) => setV({ ...v, color })} />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.6)', paddingBottom: 12 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16 },
  done: { color: '#fff', fontSize: 18, fontWeight: '800' },
  look: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16 },
  input: {
    fontSize: 30,
    lineHeight: 42,
    fontWeight: '800',
    textAlign: 'center',
    minWidth: 120,
    maxWidth: '100%',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 10,
  },
});
