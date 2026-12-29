import { base64ToBytes, hexToBytes, httpsUrl } from '../crypto';
import { nativeFetch, type FetcherFn } from '../platform/bridge';
import type { ProviderProfile } from '../types';

export interface AiAnalysisRequest {
  profile: ProviderProfile;
  apiKey: string;
  systemPrompt?: string;
  userPrompt: string;
  signal?: AbortSignal;
  fetcher?: FetcherFn;
}

export interface AiAnalysisResult {
  text: string;
  reasoning?: string;
  usage?: { inputTokens?: number; outputTokens?: number; totalTokens?: number };
}

export const RECOMMENDED_MODELS: Record<string, string[]> = {
  dashscope: ['qwen-max', 'qwen-plus', 'qwen-long', 'qwen3-235b-a22b'],
  deepseek: ['deepseek-chat', 'deepseek-reasoner'],
  gemini: ['gemini-2.5-flash', 'gemini-2.5-pro'],
  openai: ['gpt-4.1-mini', 'gpt-4.1', 'o4-mini'],
  'dashscope-minimax': [
    'MiniMax/speech-2.8-turbo',
    'MiniMax/speech-2.8-hd',
    'MiniMax/speech-02-turbo',
    'MiniMax/speech-02-hd',
  ],
  'dashscope-cosyvoice': ['cosyvoice-v3.5-plus', 'cosyvoice-v3.5-flash', 'cosyvoice-v3-flash', 'cosyvoice-v3-plus', 'cosyvoice-v2', 'cosyvoice-v1'],
  'dashscope-qwen-tts': ['qwen3-tts-vc-2026-01-22', 'qwen3-tts-flash', 'qwen-tts'],
  'gemini-tts': ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts', 'gemini-2.5-flash-preview-tts'],
  'openai-tts': ['tts-1', 'tts-1-hd', 'gpt-4o-mini-tts'],
  system: ['system-default'],
};

export const CHINESE_VOICES: Record<string, Array<{ id: string; label: string }>> = {
  'dashscope-minimax': [
    { id: 'female-yujie', label: '御姐女声 (female-yujie)' },
    { id: 'female-chengshu', label: '成熟知性女声 (female-chengshu)' },
    { id: 'female-tianmei', label: '甜美女声 (female-tianmei)' },
    { id: 'female-shaonv', label: '少女女声 (female-shaonv)' },
    { id: 'audiobook_female_1', label: '有声书女声 1' },
    { id: 'audiobook_female_2', label: '有声书女声 2' },
    { id: 'presenter_female', label: '专业女主播 (presenter_female)' },
    { id: 'male-qn-qingse', label: '青涩男声 (male-qn-qingse)' },
    { id: 'male-qn-jingying', label: '精英男声 (male-qn-jingying)' },
    { id: 'audiobook_male_1', label: '有声书男声 1' },
  ],
  'dashscope-cosyvoice': [
    { id: 'longqiang_v3', label: '龙嫱 · 浪漫风情/魅惑女声 (v3-flash)' },
    { id: 'longmiao_v3', label: '龙妙 · 魅惑灵动女声 (v3-flash)' },
    { id: 'longwan_v3', label: '龙婉 · 知性优雅女声 (v3-flash)' },
    { id: 'longyuan_v3', label: '龙媛 · 温婉柔美女声 (v3-flash)' },
    { id: 'longyue_v3', label: '龙悦 · 甜美清亮女声 (v3-flash)' },
    { id: 'longanhuan', label: '龙安欢 · 活力女声 (v3-plus/flash)' },
    { id: 'longanyang', label: '龙安洋 · 阳光男声 (v3-plus/flash)' },
    { id: 'longxiaochun_v2', label: '龙小淳 · 温婉女声 (v2)' },
    { id: 'longxiaoxia_v2', label: '龙小夏 · 知性女声 (v2)' },
    { id: 'longlaotie_v2', label: '龙老铁 · 磁性男声 (v2)' },
    { id: 'longshuo_v2', label: '龙硕 · 播音男声 (v2)' },
  ],
  'dashscope-qwen-tts': [
    { id: 'Katerina', label: 'Katerina · 御姐磁性女声' },
    { id: 'Serena', label: 'Serena · 温柔细腻女声' },
    { id: 'Cherry', label: 'Cherry · 亲切自然女声' },
    { id: 'Cindy', label: 'Cindy · 娇柔甜美女声' },
    { id: 'Chelsie', label: 'Chelsie · 活力甜美女声' },
    { id: 'Ethan', label: 'Ethan · 沉稳中文男声' },
    { id: 'Vincent', label: 'Vincent · 故事烟嗓男声' },
  ],
  'gemini-tts': [
    { id: 'Aoede', label: 'Aoede · 中文优雅女声' },
    { id: 'Leda', label: 'Leda · 中文柔美女声' },
    { id: 'Kore', label: 'Kore · 中文温润女声' },
    { id: 'Zephyr', label: 'Zephyr · 中文轻盈女声' },
    { id: 'Puck', label: 'Puck · 中文自然男声' },
    { id: 'Fenrir', label: 'Fenrir · 中文低沉男声' },
  ],
  'openai-tts': [
    { id: 'alloy', label: 'Alloy' },
    { id: 'nova', label: 'Nova' },
    { id: 'shimmer', label: 'Shimmer' },
    { id: 'echo', label: 'Echo' },
  ],
  system: [{ id: 'zh-CN', label: '系统默认中文语音' }],
};

export function defaultBaseUrlForProtocol(protocol: ProviderProfile['protocol']): string {
  switch (protocol) {
    case 'dashscope':
      return 'https://dashscope.aliyuncs.com/compatible-mode/v1';
    case 'deepseek':
      return 'https://api.deepseek.com/v1';
    case 'gemini':
      return 'https://generativelanguage.googleapis.com/v1beta';
    case 'gemini-tts':
      return 'https://generativelanguage.googleapis.com/v1beta/interactions';
    case 'dashscope-cosyvoice':
      return 'https://dashscope.aliyuncs.com/api/v1/services/audio/tts/SpeechSynthesizer';
    case 'dashscope-minimax':
    case 'dashscope-qwen-tts':
      return 'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation';
    case 'openai':
    case 'openai-tts':
      return 'https://api.openai.com/v1';
    case 'system':
      return '';
  }
}

function upgradeAliyunOssHttps(rawUrl: string): string {
  const u = new URL(rawUrl);
  if (u.protocol === 'http:' && /\.oss-[a-z0-9-]+\.aliyuncs\.com$/i.test(u.hostname)) {
    u.protocol = 'https:';
  }
  return httpsUrl(u.href, { allowLocalHttp: true }).href;
}

export interface VisionOcrRequest {
  profile: ProviderProfile;
  apiKey: string;
  imageDataUrl: string;
  prompt?: string;
  signal?: AbortSignal;
  fetcher?: FetcherFn;
}

/**
 * Explicit user-triggered multimodal AI OCR / translation for scanned PDF pages.
 */
export async function runVisionOcr(req: VisionOcrRequest): Promise<AiAnalysisResult> {
  const fetcher = req.fetcher || nativeFetch;
  const { profile, apiKey, imageDataUrl, signal } = req;
  const prompt =
    req.prompt?.trim() ||
    '请准确识别并提取这张扫描页面图片中的全部文字内容，保留原有段落结构；如含公式或表格请用简洁 Markdown 表达，不要添加多余解释。';

  if (!apiKey.trim()) throw new Error('请先配置支持多模态的 AI 供应商 API Key');
  if (!/^data:image\/(?:png|jpeg|webp);base64,/i.test(imageDataUrl)) {
    throw new Error('无效的图片数据格式');
  }

  if (profile.protocol === 'gemini') {
    const base = httpsUrl(profile.baseUrl || defaultBaseUrlForProtocol('gemini'), {
      allowLocalHttp: true,
    })
      .href.replace(/\/$/, '');
    const m = /^data:(image\/[a-z+]+);base64,(.+)$/i.exec(imageDataUrl);
    const mimeType = m?.[1] || 'image/jpeg';
    const b64 = m?.[2] || '';
    const url = `${base}/models/${encodeURIComponent(profile.model)}:generateContent?key=${encodeURIComponent(apiKey.trim())}`;
    const res = await fetcher(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [{ text: prompt }, { inlineData: { mimeType, data: b64 } }],
          },
        ],
      }),
      signal,
    });
    if (!res.ok) throw new Error(`Gemini Vision OCR 失败 (HTTP ${res.status})`);
    const data = await res.json<{
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    }>();
    const text =
      data?.candidates?.[0]?.content?.parts
        ?.map((p) => p.text || '')
        .join('')
        .trim() || '';
    return { text };
  }

  // OpenAI-compatible & DashScope (qwen-vl-max / qwen-vl-plus / gpt-4o)
  const base = httpsUrl(profile.baseUrl || defaultBaseUrlForProtocol(profile.protocol), {
    allowLocalHttp: true,
  })
    .href.replace(/\/$/, '');
  const res = await fetcher(`${base}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey.trim()}`,
    },
    body: JSON.stringify({
      model: profile.model,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            { type: 'image_url', image_url: { url: imageDataUrl } },
          ],
        },
      ],
    }),
    signal,
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`多模态 OCR 请求失败 (HTTP ${res.status})${detail ? `: ${detail.slice(0, 140)}` : ''}`);
  }
  const data = await res.json<{
    choices?: Array<{ message?: { content?: string } }>;
  }>();
  return { text: String(data?.choices?.[0]?.message?.content || '').trim() };
}

export async function runAiAnalysis(req: AiAnalysisRequest): Promise<AiAnalysisResult> {
  const fetcher = req.fetcher || nativeFetch;
  const { profile, apiKey, userPrompt, signal } = req;
  const systemPrompt =
    req.systemPrompt ||
    '你是专业阅读助手，请用清晰、结构化的简体中文回答用户关于当前阅读内容的问题。';

  if (!apiKey.trim()) throw new Error('请先配置该 AI 供应商的 API Key');

  if (profile.protocol === 'gemini') {
    const base = httpsUrl(profile.baseUrl || defaultBaseUrlForProtocol('gemini'), { allowLocalHttp: true })
      .href.replace(/\/$/, '');
    const url = `${base}/models/${encodeURIComponent(profile.model)}:generateContent?key=${encodeURIComponent(apiKey.trim())}`;
    const res = await fetcher(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      }),
      signal,
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Gemini HTTP ${res.status}: ${errText.slice(0, 240)}`);
    }
    const data = await res.json<{
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number };
    }>();
    const text =
      data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
    return {
      text: text.trim(),
      usage: {
        inputTokens: data.usageMetadata?.promptTokenCount,
        outputTokens: data.usageMetadata?.candidatesTokenCount,
        totalTokens: data.usageMetadata?.totalTokenCount,
      },
    };
  }

  // OpenAI / DashScope compatible / DeepSeek native
  const base = httpsUrl(profile.baseUrl || defaultBaseUrlForProtocol(profile.protocol), {
    allowLocalHttp: true,
  }).href.replace(/\/$/, '');
  const endpoint = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
  const res = await fetcher(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey.trim()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: profile.model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
    signal,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    if (/The product is not activated/i.test(errText)) {
      throw new Error('阿里云百炼提示该模型商品未开通，请前往百炼控制台开通后再试。');
    }
    throw new Error(`AI 请求失败 (HTTP ${res.status}): ${errText.slice(0, 240)}`);
  }

  const data = await res.json<{
    choices?: Array<{ message?: { content?: string; reasoning_content?: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
  }>();
  const msg = data.choices?.[0]?.message;
  return {
    text: (msg?.content || '').trim(),
    reasoning: msg?.reasoning_content?.trim() || undefined,
    usage: {
      inputTokens: data.usage?.prompt_tokens,
      outputTokens: data.usage?.completion_tokens,
      totalTokens: data.usage?.total_tokens,
    },
  };
}

export interface TtsSynthesisResult {
  bytes: Uint8Array;
  mimeType: string;
}

function wrapPcm16MonoAsWav(pcm: Uint8Array, sampleRate = 24000): Uint8Array {
  const header = new ArrayBuffer(44);
  const v = new DataView(header);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  v.setUint32(4, 36 + pcm.byteLength, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  writeStr(36, 'data');
  v.setUint32(40, pcm.byteLength, true);
  const out = new Uint8Array(44 + pcm.byteLength);
  out.set(new Uint8Array(header), 0);
  out.set(pcm, 44);
  return out;
}

/**
 * Synthesize speech audio bytes supporting DashScope MiniMax (direct hex/URL string output.audio & base_resp),
 * DashScope CosyVoice HTTP SpeechSynthesizer, DashScope Qwen-TTS, Gemini TTS (Interactions & generateContent),
 * and OpenAI-compatible (including local Fish Speech/GPT-SoVITS).
 */
export async function synthesizeSpeech(params: {
  profile: ProviderProfile;
  apiKey: string;
  text: string;
  signal?: AbortSignal;
  fetcher?: FetcherFn;
}): Promise<TtsSynthesisResult> {
  const fetcher = params.fetcher || nativeFetch;
  const { profile, apiKey, text, signal } = params;
  const cleanText = text.trim();
  if (!cleanText) throw new Error('朗读文本不能为空');

  if (profile.protocol === 'dashscope-minimax') {
    const endpoint = httpsUrl(
      profile.baseUrl || defaultBaseUrlForProtocol('dashscope-minimax'),
      { allowLocalHttp: true }
    ).href;
    const format = ['mp3', 'wav', 'flac', 'pcm'].includes(profile.format || '')
      ? (profile.format as string)
      : 'mp3';
    const rate = Math.max(0.5, Math.min(2, profile.speed || 1.0));
    const res = await fetcher(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey.trim()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: profile.model || 'MiniMax/speech-2.8-turbo',
        input: {
          text: cleanText,
          voice_setting: {
            voice_id: profile.voice || 'female-yujie',
            speed: rate,
            vol: 1,
            pitch: 0,
          },
          audio_setting: {
            format,
            sample_rate: 32000,
          },
        },
      }),
      signal,
    });
    const payload = await res.json<Record<string, unknown>>().catch((): Record<string, unknown> => ({}));
    if (!res.ok) {
      const msg = String(payload.message || payload.code || `HTTP ${res.status}`);
      if (/The product is not activated/i.test(msg)) {
        throw new Error('阿里云百炼 MiniMax 商品未开通，请前往百炼控制台免费开通后再试。');
      }
      throw new Error(`百炼 MiniMax 合成失败: ${msg}`);
    }
    const output = (payload.output || {}) as Record<string, unknown>;
    const baseResp = output.base_resp as { status_code?: number; status_msg?: string } | undefined;
    if (baseResp && typeof baseResp.status_code === 'number' && baseResp.status_code !== 0) {
      throw new Error(`MiniMax 返回错误 (${baseResp.status_code}): ${baseResp.status_msg || 'Unknown'}`);
    }

    const audioCandidate =
      output.audio ??
      (output.data as Record<string, unknown> | undefined)?.audio ??
      output.audio_url ??
      output.demo_audio;

    const mimeType =
      format === 'wav' ? 'audio/wav' : format === 'flac' ? 'audio/flac' : format === 'pcm' ? 'audio/pcm' : 'audio/mpeg';

    if (typeof audioCandidate === 'string' && audioCandidate.trim()) {
      const s = audioCandidate.trim();
      if (/^https?:\/\//i.test(s)) {
        const audioRes = await fetcher(upgradeAliyunOssHttps(s), { signal });
        if (!audioRes.ok) throw new Error(`下载音频失败 (HTTP ${audioRes.status})`);
        return { bytes: new Uint8Array(await audioRes.arrayBuffer()), mimeType };
      }
      if (/^[0-9a-f]+$/i.test(s) && s.length % 2 === 0) {
        return { bytes: hexToBytes(s), mimeType };
      }
      return { bytes: base64ToBytes(s), mimeType };
    }

    if (audioCandidate && typeof audioCandidate === 'object') {
      const obj = audioCandidate as { url?: string; data?: string };
      if (obj.url) {
        const audioRes = await fetcher(upgradeAliyunOssHttps(obj.url), { signal });
        if (!audioRes.ok) throw new Error(`下载音频失败 (HTTP ${audioRes.status})`);
        return { bytes: new Uint8Array(await audioRes.arrayBuffer()), mimeType };
      }
      if (obj.data) {
        const d = obj.data.trim();
        return {
          bytes: /^[0-9a-f]+$/i.test(d) && d.length % 2 === 0 ? hexToBytes(d) : base64ToBytes(d),
          mimeType,
        };
      }
    }
    throw new Error('No audio URL or data returned from DashScope MiniMax');
  }

  if (profile.protocol === 'dashscope-cosyvoice') {
    const parsedUrl = httpsUrl(
      profile.baseUrl || defaultBaseUrlForProtocol('dashscope-cosyvoice'),
      { allowLocalHttp: true }
    );
    // Auto-correct legacy multimodal-generation path to CosyVoice HTTP SpeechSynthesizer endpoint
    if (/\/multimodal-generation\/generation\/?$/i.test(parsedUrl.pathname)) {
      parsedUrl.pathname = '/api/v1/services/audio/tts/SpeechSynthesizer';
    }
    const format = ['mp3', 'wav', 'opus', 'pcm'].includes(profile.format || '')
      ? (profile.format as string)
      : 'mp3';
    const rate = Math.max(0.5, Math.min(2, profile.speed || 1.0));
    const voice = profile.voice || (profile.model === 'cosyvoice-v3-plus' ? 'longanhuan' : 'longqiang_v3');
    const res = await fetcher(parsedUrl.href, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey.trim()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: profile.model || 'cosyvoice-v3-flash',
        input: {
          text: cleanText,
          voice,
          format,
          rate,
          ...(format === 'opus' ? { sample_rate: 24000 } : {}),
        },
      }),
      signal,
    });
    const ct = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (res.ok && (ct.startsWith('audio/') || ct === 'application/octet-stream')) {
      const mimeType = ct.startsWith('audio/')
        ? ct
        : format === 'wav'
          ? 'audio/wav'
          : format === 'opus'
            ? 'audio/opus'
            : 'audio/mpeg';
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (!bytes.byteLength) throw new Error('百炼 CosyVoice 返回空音频');
      return { bytes, mimeType };
    }
    const payload = await res.json<Record<string, unknown>>().catch((): Record<string, unknown> => ({}));
    if (!res.ok) {
      throw new Error(
        `百炼 CosyVoice 合成失败 (HTTP ${res.status}): ${String(payload.message || payload.code || '')}`
      );
    }
    if (payload.code) {
      throw new Error(`百炼 CosyVoice 错误: ${String(payload.message || payload.code)}`);
    }
    const output = (payload.output || {}) as Record<string, unknown>;
    const audioObj = (output.audio || {}) as { url?: string; data?: string };
    const url = audioObj.url || (typeof output.audio_url === 'string' ? output.audio_url : '');
    const mimeType = format === 'wav' ? 'audio/wav' : 'audio/mpeg';
    if (url) {
      const audioRes = await fetcher(upgradeAliyunOssHttps(url), { signal });
      if (!audioRes.ok) throw new Error(`下载音频失败 (HTTP ${audioRes.status})`);
      return { bytes: new Uint8Array(await audioRes.arrayBuffer()), mimeType };
    }
    if (audioObj.data) {
      return { bytes: base64ToBytes(audioObj.data), mimeType };
    }
    throw new Error('No audio returned from DashScope CosyVoice');
  }

  if (profile.protocol === 'dashscope-qwen-tts') {
    const endpoint = httpsUrl(
      profile.baseUrl || defaultBaseUrlForProtocol('dashscope-qwen-tts'),
      { allowLocalHttp: true }
    ).href;
    const res = await fetcher(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey.trim()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: profile.model || 'qwen3-tts-flash',
        input: {
          text: cleanText,
          voice: profile.voice || 'Cherry',
          language_type: 'Chinese',
        },
        parameters: {
          rate: profile.speed || 1.0,
        },
      }),
      signal,
    });
    const payload = await res.json<Record<string, unknown>>().catch((): Record<string, unknown> => ({}));
    if (!res.ok) {
      throw new Error(`百炼语音合成失败 (HTTP ${res.status}): ${String(payload.message || '')}`);
    }
    const output = (payload.output || {}) as Record<string, unknown>;
    const audioObj = (output.audio || {}) as { url?: string; data?: string };
    const url = audioObj.url || (typeof output.audio_url === 'string' ? output.audio_url : '');
    if (url) {
      const audioRes = await fetcher(upgradeAliyunOssHttps(url), { signal });
      if (!audioRes.ok) throw new Error(`下载音频失败 (HTTP ${audioRes.status})`);
      return { bytes: new Uint8Array(await audioRes.arrayBuffer()), mimeType: 'audio/wav' };
    }
    if (audioObj.data) {
      return { bytes: base64ToBytes(audioObj.data), mimeType: 'audio/wav' };
    }
    throw new Error('No audio returned from DashScope Qwen-TTS');
  }

  if (profile.protocol === 'gemini-tts') {
    if (!apiKey.trim()) throw new Error('请先配置 Gemini TTS 的 API Key');
    const rawEndpoint = profile.baseUrl || defaultBaseUrlForProtocol('gemini-tts');
    const parsedUrl = httpsUrl(rawEndpoint, { allowLocalHttp: true });
    const model = profile.model || 'gemini-3.8-flash-tts';
    const voice = profile.voice || 'Aoede';
    const useInteractions =
      /\/interactions\/?$/i.test(parsedUrl.pathname) || /^gemini-3\./i.test(model);

    if (useInteractions) {
      const url = /\/interactions\/?$/i.test(parsedUrl.pathname)
        ? parsedUrl.href
        : `${parsedUrl.href.replace(/\/$/, '')}/interactions`;
      const res = await fetcher(url, {
        method: 'POST',
        headers: {
          'x-goog-api-key': apiKey.trim(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          input: [{ type: 'user_input', content: [{ type: 'text', text: cleanText }] }],
          response_format: { type: 'audio' },
          generation_config: { speech_config: [{ voice }] },
          store: false,
        }),
        signal,
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`Gemini TTS 失败 (HTTP ${res.status}): ${errText.slice(0, 220)}`);
      }
      const result = await res.json<{
        status?: string;
        steps?: Array<{ type?: string; content?: Array<{ type?: string; mime_type?: string; data?: string }> }>;
      }>();
      if (result?.status && result.status !== 'completed') {
        throw new Error(`Gemini TTS 未完成 (${result.status})`);
      }
      const blocks = (result?.steps || [])
        .filter((s) => s?.type === 'model_output' && Array.isArray(s.content))
        .flatMap((s) => s.content || [])
        .filter((c) => c?.type === 'audio' && typeof c.data === 'string' && c.data);
      if (blocks.length === 0) throw new Error('Gemini TTS 未返回音频数据');
      return {
        bytes: base64ToBytes(blocks[0].data!),
        mimeType: blocks[0].mime_type || 'audio/wav',
      };
    }

    // Gemini 2.5 generateContent AUDIO modality fallback
    const base = parsedUrl.href.replace(/\/interactions\/?$/i, '').replace(/\/$/, '');
    const url = `${base}/models/${encodeURIComponent(model)}:generateContent`;
    const res = await fetcher(url, {
      method: 'POST',
      headers: {
        'x-goog-api-key': apiKey.trim(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: cleanText }] }],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } },
          },
        },
      }),
      signal,
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Gemini TTS 失败 (HTTP ${res.status}): ${errText.slice(0, 220)}`);
    }
    const data = await res.json<{
      candidates?: Array<{
        content?: { parts?: Array<{ inlineData?: { mimeType?: string; data?: string } }> };
      }>;
    }>();
    const inline = data?.candidates?.[0]?.content?.parts?.find((p) => p?.inlineData?.data)?.inlineData;
    if (!inline?.data) throw new Error('Gemini TTS 未返回音频数据');
    const rawBytes = base64ToBytes(inline.data);
    const mt = (inline.mimeType || 'audio/wav').toLowerCase();
    if (mt.includes('pcm') || mt.includes('l16')) {
      const rateMatch = /rate=(\d+)/i.exec(mt);
      return {
        bytes: wrapPcm16MonoAsWav(rawBytes, rateMatch ? Number(rateMatch[1]) : 24000),
        mimeType: 'audio/wav',
      };
    }
    return { bytes: rawBytes, mimeType: inline.mimeType || 'audio/wav' };
  }

  // OpenAI-compatible TTS (also supports local Fish Speech / GPT-SoVITS / CosyVoice endpoints)
  const base = httpsUrl(profile.baseUrl || defaultBaseUrlForProtocol('openai-tts'), {
    allowLocalHttp: true,
  }).href.replace(/\/$/, '');
  const endpoint = base.endsWith('/audio/speech') ? base : `${base}/audio/speech`;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey.trim()) headers.Authorization = `Bearer ${apiKey.trim()}`;

  const res = await fetcher(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: profile.model || 'tts-1',
      input: cleanText,
      voice: profile.voice || 'nova',
      speed: profile.speed || 1.0,
      response_format: profile.format || 'mp3',
    }),
    signal,
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`TTS 请求失败 (HTTP ${res.status}): ${errText.slice(0, 200)}`);
  }
  return {
    bytes: new Uint8Array(await res.arrayBuffer()),
    mimeType: res.headers.get('content-type') || 'audio/mpeg',
  };
}

/**
 * Split long chapter text into sentence-aligned chunks for TTS synthesis.
 */
export function splitTextIntoSpeechSegments(text: string, maxChars = 420): string[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];
  const paragraphs = normalized.split(/\n+/).map((p) => p.trim()).filter(Boolean);
  const segments: string[] = [];
  let buf = '';

  for (const para of paragraphs) {
    if (buf.length + para.length + 1 <= maxChars) {
      buf = buf ? `${buf}\n${para}` : para;
      continue;
    }
    if (buf) {
      segments.push(buf);
      buf = '';
    }
    if (para.length <= maxChars) {
      buf = para;
      continue;
    }
    // Split long paragraph by sentence punctuation
    const sentences = para.match(/[^。！？!?\n]+[。！？!?\n]*/g) || [para];
    for (const s of sentences) {
      if (buf.length + s.length <= maxChars) {
        buf += s;
      } else {
        if (buf) segments.push(buf.trim());
        if (s.length > maxChars) {
          for (let i = 0; i < s.length; i += maxChars) {
            segments.push(s.slice(i, i + maxChars).trim());
          }
          buf = '';
        } else {
          buf = s;
        }
      }
    }
  }
  if (buf.trim()) segments.push(buf.trim());
  return segments;
}


// ---------- Alibaba Bailian Voice Cloning (Qwen-TTS-VC Local Base64 + CosyVoice HTTPS URL) ----------

export const BAILIAN_VOICE_CUSTOMIZATION_URL =
  'https://dashscope.aliyuncs.com/api/v1/services/audio/tts/customization';

export const BAILIAN_CLONE_MODELS = [
  'qwen3-tts-vc-2026-01-22',
  'cosyvoice-v3.5-plus',
  'cosyvoice-v3.5-flash',
  'cosyvoice-v3-plus',
  'cosyvoice-v3-flash',
] as const;

export function isQwenVcModel(model: string): boolean {
  return /^qwen3-tts-vc/i.test(String(model || '').trim());
}

export function normalizePublicAudioUrl(rawUrl: string): string {
  const u = new URL(String(rawUrl || '').trim());
  if (u.protocol !== 'https:') {
    throw new Error('CosyVoice 声音复刻需要公网 HTTPS 音频下载直链 URL');
  }
  if (/^\/f\/[a-z0-9]+\/?$/i.test(u.pathname) && !u.searchParams.has('dl')) {
    u.searchParams.set('dl', '1');
  }
  return u.href;
}

async function dashScopeCustomPost(
  apiKey: string,
  body: Record<string, unknown>,
  opts: { signal?: AbortSignal; fetcher?: FetcherFn } = {}
): Promise<Record<string, unknown>> {
  const key = apiKey.trim();
  if (!key || /[\r\n]/.test(key)) throw new Error('请先填写有效的阿里云百炼 API Key');
  const fetcher = opts.fetcher || nativeFetch;
  const res = await fetcher(BAILIAN_VOICE_CUSTOMIZATION_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: opts.signal,
  });
  if (!res.ok) {
    let detail = '';
    try {
      const j = await res.json<{ code?: string; message?: string; error?: { message?: string } }>();
      detail = [j?.code, j?.message, j?.error?.message].filter(Boolean).join(': ');
    } catch {
      detail = (await res.text().catch(() => '')).slice(0, 180);
    }
    throw new Error(detail ? `HTTP ${res.status}: ${detail}` : `HTTP ${res.status}`);
  }
  const result = await res.json<Record<string, unknown>>();
  if (result?.code) throw new Error(String(result.message || result.code));
  return result;
}

export async function createBailianCustomVoice(params: {
  apiKey: string;
  targetModel: string;
  preferredName?: string;
  audioDataUri?: string;
  audioUrl?: string;
  signal?: AbortSignal;
  fetcher?: FetcherFn;
}): Promise<{ voiceId: string; status: string; targetModel: string }> {
  const cleanName =
    String(params.preferredName || 'mybook')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 16) || 'mybook';
  const targetModel = String(params.targetModel || '').trim();
  if (!targetModel) throw new Error('请选择复刻目标模型');

  if (isQwenVcModel(targetModel)) {
    const uri = String(params.audioDataUri || '').trim();
    if (!/^data:audio\/(?:wav|x-wav|mpeg|mp3|mp4|m4a);base64,[A-Za-z0-9+/=\s]+$/i.test(uri)) {
      throw new Error('请选择有效的 WAV / MP3 / M4A 本地音频文件');
    }
    const result = await dashScopeCustomPost(
      params.apiKey,
      {
        model: 'qwen-voice-enrollment',
        input: {
          action: 'create',
          target_model: targetModel,
          preferred_name: cleanName,
          audio: { data: uri },
        },
      },
      { signal: params.signal, fetcher: params.fetcher }
    );
    const out = (result.output || {}) as Record<string, unknown>;
    const voiceId = String(out.voice || out.voice_id || '').trim();
    if (!voiceId) throw new Error('百炼未返回新音色 ID');
    return { voiceId, status: 'OK', targetModel };
  }

  const directUrl = normalizePublicAudioUrl(params.audioUrl || '');
  const prefix = cleanName.replace(/[^a-z0-9]/gi, '').toLowerCase().slice(0, 10) || 'voice';
  const result = await dashScopeCustomPost(
    params.apiKey,
    {
      model: 'voice-enrollment',
      input: {
        action: 'create_voice',
        target_model: targetModel,
        prefix,
        url: directUrl,
      },
    },
    { signal: params.signal, fetcher: params.fetcher }
  );
  const out = (result.output || {}) as Record<string, unknown>;
  const voiceId = String(out.voice_id || '').trim();
  if (!voiceId) throw new Error('百炼未返回新音色 ID');
  return { voiceId, status: 'DEPLOYING', targetModel };
}

export async function queryBailianCustomVoice(params: {
  apiKey: string;
  voiceId: string;
  signal?: AbortSignal;
  fetcher?: FetcherFn;
}): Promise<{ voiceId: string; status: string }> {
  const result = await dashScopeCustomPost(
    params.apiKey,
    {
      model: 'voice-enrollment',
      input: { action: 'query_voice', voice_id: params.voiceId },
    },
    { signal: params.signal, fetcher: params.fetcher }
  );
  const out = (result.output || {}) as Record<string, unknown>;
  return { voiceId: params.voiceId, status: String(out.status || 'UNKNOWN') };
}

export async function listBailianCustomVoices(params: {
  apiKey: string;
  targetModel: string;
  page?: number;
  signal?: AbortSignal;
  fetcher?: FetcherFn;
}): Promise<Array<{ id: string; model: string; status: string }>> {
  const qwenVc = isQwenVcModel(params.targetModel);
  const payload = qwenVc
    ? { model: 'qwen-voice-enrollment', input: { action: 'list', page_size: 20, page_index: params.page || 0 } }
    : { model: 'voice-enrollment', input: { action: 'list_voice', page_size: 20, page_index: params.page || 0 } };
  const result = await dashScopeCustomPost(params.apiKey, payload, {
    signal: params.signal,
    fetcher: params.fetcher,
  });
  const out = (result.output || {}) as Record<string, unknown>;
  const rows = Array.isArray(out.voice_list) ? (out.voice_list as Array<Record<string, unknown>>) : [];
  const voices: Array<{ id: string; model: string; status: string }> = [];
  for (const row of rows) {
    const id = String(qwenVc ? row.voice || row.voice_id || '' : row.voice_id || '').trim();
    const rowModel = String(row.target_model || params.targetModel).trim();
    if (!id || (row.target_model && rowModel !== params.targetModel)) continue;
    voices.push({
      id,
      model: rowModel,
      status: qwenVc ? 'OK' : String(row.status || 'OK'),
    });
  }
  return voices;
}

export async function syncAllBailianCustomVoices(params: {
  apiKey: string;
  signal?: AbortSignal;
  fetcher?: FetcherFn;
}): Promise<{ voices: Array<{ id: string; model: string; status: string }>; checkedModels: string[] }> {
  const voices: Array<{ id: string; model: string; status: string }> = [];
  const checkedModels: string[] = [];
  const seen = new Set<string>();
  for (const model of BAILIAN_CLONE_MODELS) {
    try {
      const rows = await listBailianCustomVoices({
        apiKey: params.apiKey,
        targetModel: model,
        signal: params.signal,
        fetcher: params.fetcher,
      });
      checkedModels.push(model);
      for (const r of rows) {
        if (!seen.has(r.id)) {
          seen.add(r.id);
          voices.push(r);
        }
      }
    } catch {
      // Ignore models not activated on this account
    }
  }
  return { voices, checkedModels };
}

export async function deleteBailianCustomVoice(params: {
  apiKey: string;
  targetModel: string;
  voiceId: string;
  signal?: AbortSignal;
  fetcher?: FetcherFn;
}): Promise<{ deleted: true; voiceId: string }> {
  const qwenVc = isQwenVcModel(params.targetModel);
  const payload = qwenVc
    ? { model: 'qwen-voice-enrollment', input: { action: 'delete', voice: params.voiceId } }
    : { model: 'voice-enrollment', input: { action: 'delete_voice', voice_id: params.voiceId } };
  await dashScopeCustomPost(params.apiKey, payload, {
    signal: params.signal,
    fetcher: params.fetcher,
  });
  return { deleted: true, voiceId: params.voiceId };
}
