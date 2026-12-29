// Zero-dependency multi-audio merger -> 24kHz Mono 16-bit PCM WAV for Bailian Voice Cloning

export function concatAudioChannels(
  sampleArrays: Float32Array[],
  sampleRate = 24000,
  gapSeconds = 0.35,
  maxSeconds = 55
): Float32Array {
  const gapSamples = Math.max(0, Math.round(sampleRate * gapSeconds));
  const maxSamples = Math.max(sampleRate, Math.round(sampleRate * maxSeconds));
  const valid = (sampleArrays || []).filter((a) => a && a.length > 0);
  if (!valid.length) return new Float32Array(0);

  let total = 0;
  for (let i = 0; i < valid.length; i++) {
    if (i > 0) total += gapSamples;
    total += valid[i].length;
    if (total >= maxSamples) {
      total = maxSamples;
      break;
    }
  }

  const out = new Float32Array(total);
  let offset = 0;
  for (let i = 0; i < valid.length && offset < total; i++) {
    if (i > 0) {
      offset = Math.min(total, offset + gapSamples);
      if (offset >= total) break;
    }
    const chunk = valid[i];
    const take = Math.min(chunk.length, total - offset);
    out.set(chunk.subarray(0, take), offset);
    offset += take;
  }
  return out;
}

export function encodeWavMono16(samples: Float32Array, sampleRate = 24000): Uint8Array {
  const numSamples = samples.length;
  const dataBytes = numSamples * 2;
  const buf = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buf);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);

  let pos = 44;
  for (let i = 0; i < numSamples; i++) {
    const s = Math.max(-1, Math.min(1, samples[i] || 0));
    view.setInt16(pos, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    pos += 2;
  }
  return new Uint8Array(buf);
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    bin += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(bin);
}

async function decodeAndResampleToMono(file: File, targetRate = 24000): Promise<Float32Array> {
  const g = globalThis as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
    OfflineAudioContext?: typeof OfflineAudioContext;
    webkitOfflineAudioContext?: typeof OfflineAudioContext;
  };
  const AudioCtx = g.AudioContext || g.webkitAudioContext;
  const OfflineCtx = g.OfflineAudioContext || g.webkitOfflineAudioContext;
  if (!AudioCtx || !OfflineCtx) {
    throw new Error('当前环境不支持 Web Audio API，无法合并多段音频');
  }
  const raw = await file.arrayBuffer();
  const ctx = new AudioCtx();
  let decoded: AudioBuffer;
  try {
    decoded = await ctx.decodeAudioData(raw.slice(0));
  } finally {
    await ctx.close?.().catch?.(() => {});
  }
  const targetLen = Math.max(1, Math.ceil(decoded.duration * targetRate));
  const offline = new OfflineCtx(1, targetLen, targetRate);
  const src = offline.createBufferSource();
  src.buffer = decoded;
  src.connect(offline.destination);
  src.start(0);
  const rendered = await offline.startRendering();
  return rendered.getChannelData(0);
}

export async function mergeAudioFilesToWav(
  files: FileList | File[],
  opts: { sampleRate?: number; gapSeconds?: number; maxSeconds?: number } = {}
): Promise<{ bytes: Uint8Array; dataUri: string; durationSec: number; fileCount: number }> {
  const sampleRate = opts.sampleRate ?? 24000;
  const gapSeconds = opts.gapSeconds ?? 0.35;
  const maxSeconds = opts.maxSeconds ?? 55;
  const list = Array.from(files || []).filter(Boolean);
  if (!list.length) throw new Error('请选择至少一个音频文件');
  const channels: Float32Array[] = [];
  for (const f of list) {
    channels.push(await decodeAndResampleToMono(f, sampleRate));
  }
  const merged = concatAudioChannels(channels, sampleRate, gapSeconds, maxSeconds);
  const wavBytes = encodeWavMono16(merged, sampleRate);
  const durationSec = Number((merged.length / sampleRate).toFixed(1));
  return {
    bytes: wavBytes,
    dataUri: `data:audio/wav;base64,${bytesToBase64(wavBytes)}`,
    durationSec,
    fileCount: list.length,
  };
}
