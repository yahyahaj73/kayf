const RATE = 24_000;

/** Browsers: decode, cut, and write a WAV every phone can play (speech: mono, 24 kHz). */
export async function cutAudio(inputs: string[], startMs: number, endMs: number) {
  const parts: Float32Array[] = [];
  for (const uri of inputs) {
    const data = await (await fetch(uri)).arrayBuffer();
    const ctx = new OfflineAudioContext(1, 1, RATE); // decodes at this rate
    const buf = await ctx.decodeAudioData(data);
    const mono = new Float32Array(buf.length);
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const ch = buf.getChannelData(c);
      for (let i = 0; i < ch.length; i++) mono[i]! += ch[i]! / buf.numberOfChannels;
    }
    parts.push(mono);
  }
  const total = parts.reduce((n, p) => n + p.length, 0);
  const all = new Float32Array(total);
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  const from = Math.max(0, Math.floor((startMs / 1000) * RATE));
  const to = endMs > 0 ? Math.min(total, Math.ceil((endMs / 1000) * RATE)) : total;
  const cut = all.subarray(from, to);
  const blob = new Blob([wav(cut)], { type: 'audio/wav' });
  return {
    uri: URL.createObjectURL(blob),
    durationMs: (cut.length / RATE) * 1000,
    mime: 'audio/wav',
    name: 'voice.wav',
  };
}

function wav(pcm: Float32Array) {
  const out = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const text = (o: number, s: string) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  out.setUint32(4, 36 + pcm.length * 2, true);
  text(8, 'WAVEfmt ');
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, 1, true);
  out.setUint32(24, RATE, true);
  out.setUint32(28, RATE * 2, true);
  out.setUint16(32, 2, true);
  out.setUint16(34, 16, true);
  text(36, 'data');
  out.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) {
    const v = Math.max(-1, Math.min(1, pcm[i]!));
    out.setInt16(44 + i * 2, v * 0x7fff, true);
  }
  return out.buffer as ArrayBuffer;
}
