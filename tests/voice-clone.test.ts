import { describe, expect, it } from 'vitest';
import {
  createBailianCustomVoice,
  deleteBailianCustomVoice,
  isQwenVcModel,
  normalizePublicAudioUrl,
  syncAllBailianCustomVoices,
} from '../src/core/ai-tts/providers';
import { concatAudioChannels, encodeWavMono16 } from '../src/core/ai-tts/audio-merge';
import { uploadSeafilePublicAudio } from '../src/core/sources/remote-sources';
import { normalizeBackupSnapshot } from '../src/core/sync/sync-engine';
import type { HttpResponseLike } from '../src/core/platform/bridge';

function mockRes(body: unknown, status = 200): HttpResponseLike {
  const txt = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers({ 'content-type': 'application/json' }),
    text: async () => txt,
    json: async <T,>() => (typeof body === 'string' ? JSON.parse(body) : body) as T,
    arrayBuffer: async () => new TextEncoder().encode(txt).buffer,
  };
}

describe('Mobile Bailian Voice Cloning, Multi-Audio WAV Merge & Bidirectional Sync', () => {
  it('supports qwen3-tts-vc local Base64 upload and cosyvoice-v3.5-flash Seafile ?dl=1 URL', async () => {
    expect(isQwenVcModel('qwen3-tts-vc-2026-01-22')).toBe(true);
    expect(normalizePublicAudioUrl('https://pan.example.com/f/abc123/')).toBe(
      'https://pan.example.com/f/abc123/?dl=1'
    );

    const qwenCreated = await createBailianCustomVoice({
      apiKey: 'sk-test',
      targetModel: 'qwen3-tts-vc-2026-01-22',
      preferredName: 'novel',
      audioDataUri: 'data:audio/wav;base64,UklGRg==',
      fetcher: async (_url, init) => {
        const b = JSON.parse(String(init?.body || '{}'));
        expect(b.model).toBe('qwen-voice-enrollment');
        expect(b.input.action).toBe('create');
        return mockRes({ output: { voice: 'qwen-tts-vc-novel-1' } });
      },
    });
    expect(qwenCreated.voiceId).toBe('qwen-tts-vc-novel-1');

    const synced = await syncAllBailianCustomVoices({
      apiKey: 'sk-test',
      fetcher: async (_url, init) => {
        const b = JSON.parse(String(init?.body || '{}'));
        if (b.model === 'qwen-voice-enrollment') {
          return mockRes({
            output: {
              voice_list: [{ voice: 'qwen-tts-vc-novel-1', target_model: 'qwen3-tts-vc-2026-01-22' }],
            },
          });
        }
        return mockRes({
          output: {
            voice_list: [
              { voice_id: 'cosyvoice-v3.5-plus-v1', target_model: 'cosyvoice-v3.5-plus', status: 'OK' },
            ],
          },
        });
      },
    });
    expect(synced.voices.map((v) => v.id)).toContain('qwen-tts-vc-novel-1');
    expect(synced.voices.map((v) => v.id)).toContain('cosyvoice-v3.5-plus-v1');

    const del = await deleteBailianCustomVoice({
      apiKey: 'sk-test',
      targetModel: 'cosyvoice-v3.5-plus',
      voiceId: 'cosyvoice-v3.5-plus-v1',
      fetcher: async () => mockRes({ output: {} }),
    });
    expect(del.deleted).toBe(true);
  });

  it('merges multi-clip audio to 24kHz mono WAV and restores desktop clonedVoices in backup snapshot', async () => {
    const merged = concatAudioChannels([new Float32Array([0.2, -0.2]), new Float32Array([0.5])], 10, 0.2, 10);
    const wav = encodeWavMono16(merged, 24000);
    expect(wav.byteLength).toBe(44 + merged.length * 2);

    const desktopBackup = {
      schema: 1,
      version: '2.5.250',
      localStorage: {
        'xlp-local-cloned-voices-v1': JSON.stringify([
          { id: 'cosyvoice-v3.5-flash-desk1', model: 'cosyvoice-v3.5-flash', label: '女声', status: 'OK', createdAt: 100 },
        ]),
      },
    };
    const norm = normalizeBackupSnapshot(desktopBackup);
    expect(norm.clonedVoices?.length).toBe(1);
    expect(norm.clonedVoices?.[0].id).toBe('cosyvoice-v3.5-flash-desk1');

    const uploaded = await uploadSeafilePublicAudio({
      baseUrl: 'https://pan.example.com',
      repoId: '11111111-2222-3333-4444-555555555555',
      token: 'sf-tok',
      rootPath: '/Ebook',
      fileName: 'clip.wav',
      bytes: wav,
      fetcher: async (url, init) => {
        const u = new URL(url);
        if (u.pathname.endsWith('/dir/') && (!init?.method || init.method === 'GET')) return mockRes([]);
        if (u.pathname.endsWith('/dir/') && init?.method === 'POST') return mockRes('', 201);
        if (u.pathname.endsWith('/file/')) return mockRes('', 404);
        if (u.pathname.endsWith('/upload-link/')) return mockRes('"https://pan.example.com/seafhttp/upload-api/u1"');
        if (u.pathname.includes('/upload-api/')) return mockRes([{ name: 'clip.wav' }]);
        if (u.pathname === '/api/v2.1/share-links/') return mockRes({ link: 'https://pan.example.com/f/share99/' });
        throw new Error(`Unexpected ${url}`);
      },
    });
    expect(uploaded.url).toBe('https://pan.example.com/f/share99/?dl=1');
  });
});
