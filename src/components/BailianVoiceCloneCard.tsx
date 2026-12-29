import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Mic, RefreshCw, Trash2, Upload, Check } from 'lucide-react';
import {
  createBailianCustomVoice,
  deleteBailianCustomVoice,
  isQwenVcModel,
  queryBailianCustomVoice,
  syncAllBailianCustomVoices,
} from '../core/ai-tts/providers';
import { mergeAudioFilesToWav } from '../core/ai-tts/audio-merge';
import { uploadSeafilePublicAudio } from '../core/sources/remote-sources';
import type { ClonedVoiceRecord, SourceProfile } from '../core/types';

interface BailianVoiceCloneCardProps {
  apiKey: string;
  seafileSources: SourceProfile[];
  getSourceSecret: (id: string) => Promise<string>;
  clonedVoices: ClonedVoiceRecord[];
  onUpsertVoices: (items: ClonedVoiceRecord[]) => void;
  onRemoveVoice: (voiceId: string) => void;
  onReconcileVoices: (fetched: ClonedVoiceRecord[], checkedModels: string[]) => void;
  onApplyVoice: (model: string, voiceId: string) => void;
  showToast: (msg: string) => void;
}

const TARGET_MODEL_OPTIONS = [
  { id: 'qwen3-tts-vc-2026-01-22', label: 'qwen3-tts-vc-2026-01-22（本地直传 · 秒级可用）' },
  { id: 'cosyvoice-v3.5-plus', label: 'cosyvoice-v3.5-plus（最新旗舰 · Seafile/直链）' },
  { id: 'cosyvoice-v3.5-flash', label: 'cosyvoice-v3.5-flash（最新极速 · Seafile/直链）' },
  { id: 'cosyvoice-v3-plus', label: 'cosyvoice-v3-plus（Seafile/直链）' },
  { id: 'cosyvoice-v3-flash', label: 'cosyvoice-v3-flash（Seafile/直链）' },
];

async function fileToAudioDataUri(file: File): Promise<string> {
  if (file.size > 7 * 1024 * 1024) {
    throw new Error('音频文件超过 7MB（Base64 编码后可能超过 10MB 上限），请裁剪到 10~20 秒');
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      let res = String(reader.result || '');
      const ext = (file.name.split('.').pop() || '').toLowerCase();
      const mime = ext === 'wav' ? 'audio/wav' : ext === 'm4a' ? 'audio/mp4' : 'audio/mpeg';
      res = res.replace(/^data:[^;]*;base64,/i, `data:${mime};base64,`);
      resolve(res);
    };
    reader.onerror = () => reject(new Error('读取本地音频文件失败'));
    reader.readAsDataURL(file);
  });
}

export const BailianVoiceCloneCard: React.FC<BailianVoiceCloneCardProps> = ({
  apiKey,
  seafileSources,
  getSourceSecret,
  clonedVoices,
  onUpsertVoices,
  onRemoveVoice,
  onReconcileVoices,
  onApplyVoice,
  showToast,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [selectedVoiceId, setSelectedVoiceId] = useState(clonedVoices[0]?.id || '');
  const [targetModel, setTargetModel] = useState('qwen3-tts-vc-2026-01-22');
  const [prefix, setPrefix] = useState('mybook');
  const [selectedSeafileId, setSelectedSeafileId] = useState(seafileSources[0]?.id || '');
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [audioUrl, setAudioUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [statusErr, setStatusErr] = useState(false);

  const qwenMode = isQwenVcModel(targetModel);
  const effectiveSelectedId = useMemo(() => {
    if (selectedVoiceId && clonedVoices.some((v) => v.id === selectedVoiceId)) return selectedVoiceId;
    return clonedVoices[0]?.id || '';
  }, [selectedVoiceId, clonedVoices]);

  const setMsg = (msg: string, err = false) => {
    setStatusText(msg);
    setStatusErr(err);
  };

  const handleSyncRemote = async () => {
    const key = apiKey.trim();
    if (!key) {
      setMsg('请先在上方填写或复用阿里云百炼 API Key', true);
      return;
    }
    setSyncing(true);
    setMsg('正在与百炼云端双向同步全部模型自定义音色…');
    try {
      const { voices, checkedModels } = await syncAllBailianCustomVoices({ apiKey: key });
      const records: ClonedVoiceRecord[] = voices.map((v) => ({
        id: v.id,
        model: v.model,
        status: v.status,
        createdAt: Date.now(),
      }));
      onReconcileVoices(records, checkedModels);
      if (records.length) {
        setSelectedVoiceId(records[0].id);
        setMsg(`双向同步完成：已同步百炼云端 ${records.length} 个自定义音色（与桌面端保持一致）`);
      } else {
        setMsg('双向同步完成：当前百炼账号暂无自定义复刻音色');
      }
    } catch (err) {
      setMsg(`同步失败：${err instanceof Error ? err.message : String(err)}`, true);
    } finally {
      setSyncing(false);
    }
  };

  const handleRemoteDelete = async (item: ClonedVoiceRecord) => {
    const key = apiKey.trim();
    if (!key) {
      setMsg('请先在上方填写或复用阿里云百炼 API Key', true);
      return;
    }
    if (!window.confirm(`确认从阿里云百炼远程永久删除音色「${item.id}」？删除后将释放配额且不可恢复。`)) {
      return;
    }
    setBusy(true);
    setMsg(`正在从百炼远程删除音色 ${item.id}…`);
    try {
      await deleteBailianCustomVoice({
        apiKey: key,
        targetModel: item.model || targetModel,
        voiceId: item.id,
      });
      onRemoveVoice(item.id);
      setMsg(`已从百炼远程删除音色 ${item.id}`);
      showToast(`已删除远程音色 ${item.id}`);
    } catch (err) {
      setMsg(`远程删除失败：${err instanceof Error ? err.message : String(err)}`, true);
    } finally {
      setBusy(false);
    }
  };

  const handleCreate = async () => {
    const key = apiKey.trim();
    if (!key) {
      setMsg('请先在上方填写或复用阿里云百炼 API Key', true);
      return;
    }
    setBusy(true);
    try {
      let audioDataUri = '';
      let finalUrl = audioUrl.trim();

      if (qwenMode) {
        if (!selectedFiles.length) throw new Error('请先选择本地 WAV / MP3 / M4A 音频文件（支持多选合并）');
        if (selectedFiles.length > 1) {
          setMsg(`正在本机合并 ${selectedFiles.length} 段音频为单个 24kHz 单声道 WAV…`);
          const merged = await mergeAudioFilesToWav(selectedFiles);
          if (merged.bytes.byteLength > 7 * 1024 * 1024) {
            throw new Error('合并后音频超过 7MB 上限，请减少片段总时长');
          }
          setMsg(`已合并 ${merged.fileCount} 段音频（共 ${merged.durationSec}s），正在上传至百炼…`);
          audioDataUri = merged.dataUri;
        } else {
          setMsg('正在编码并上传本地音频到百炼复刻…');
          audioDataUri = await fileToAudioDataUri(selectedFiles[0]);
        }
      } else if (selectedSeafileId) {
        if (!selectedFiles.length) throw new Error('请先选择要上传到 Seafile 的本地音频文件（支持多选合并）');
        const sf = seafileSources.find((s) => s.id === selectedSeafileId);
        const sfToken = sf ? (await getSourceSecret(sf.id)).trim() : '';
        if (!sf || !sf.repoId || !sfToken) {
          throw new Error('所选 Seafile 源缺少资料库 ID 或 API Token，请先在「文件源」中完善');
        }
        const cleanPrefix = (prefix.trim() || 'voice').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16) || 'voice';
        let bytes: Uint8Array;
        let ext = 'wav';
        if (selectedFiles.length > 1) {
          setMsg(`正在本机合并 ${selectedFiles.length} 段音频为 24kHz WAV…`);
          const merged = await mergeAudioFilesToWav(selectedFiles);
          if (merged.bytes.byteLength > 10 * 1024 * 1024) {
            throw new Error('合并后音频超过 10MB 上限，请减少总时长');
          }
          bytes = merged.bytes;
          setMsg(`已合并 ${merged.fileCount} 段音频（${merged.durationSec}s），正在上传至 Seafile…`);
        } else {
          const f = selectedFiles[0];
          if (f.size > 10 * 1024 * 1024) throw new Error('音频超过 10MB 上限');
          ext = (f.name.split('.').pop() || 'wav').toLowerCase().replace(/[^a-z0-9]/g, '') || 'wav';
          bytes = new Uint8Array(await f.arrayBuffer());
          setMsg(`正在上传音频到 Seafile「${sf.name}」并生成下载直链…`);
        }
        const uploaded = await uploadSeafilePublicAudio({
          baseUrl: sf.baseUrl,
          repoId: sf.repoId,
          token: sfToken,
          rootPath: sf.rootPath || '/',
          fileOrigins: sf.fileOrigins || [],
          dir: '/xlp-voice-samples',
          fileName: `${cleanPrefix}_${Date.now()}.${ext}`,
          bytes,
        });
        finalUrl = uploaded.url;
        setAudioUrl(finalUrl);
        setMsg('已自动生成 Seafile 下载直链并回填，正在提交百炼 CosyVoice 训练…');
      } else {
        if (!finalUrl) throw new Error('请输入公网 HTTPS 音频直链，或选择 Seafile 源自动上传');
        setMsg('正在向百炼提交 CosyVoice 复刻任务…');
      }

      const label = prefix.trim() || 'mybook';
      const created = await createBailianCustomVoice({
        apiKey: key,
        targetModel,
        preferredName: label,
        audioDataUri,
        audioUrl: finalUrl,
      });

      let finalStatus = created.status;
      if (!qwenMode && finalStatus !== 'OK') {
        for (let i = 0; i < 15; i++) {
          setMsg(`音色 ${created.voiceId} 部署中（第 ${i + 1}/15 次查询）…`);
          await new Promise((r) => setTimeout(r, 2000));
          const q = await queryBailianCustomVoice({ apiKey: key, voiceId: created.voiceId });
          finalStatus = q.status;
          if (finalStatus === 'OK' || finalStatus === 'UNDEPLOYED') break;
        }
      }

      onUpsertVoices([
        {
          id: created.voiceId,
          model: targetModel,
          label,
          status: finalStatus,
          createdAt: Date.now(),
        },
      ]);
      setSelectedVoiceId(created.voiceId);
      onApplyVoice(targetModel, created.voiceId);
      setMsg(
        finalStatus === 'OK'
          ? `复刻成功！音色 ${created.voiceId} 已收录至下拉菜单并填入上方配置，可立即试听或保存。`
          : `已提交复刻（${created.voiceId} · 状态 ${finalStatus}），稍后可点「同步远端音色」。`,
        finalStatus === 'UNDEPLOYED'
      );
      showToast(`新音色已就绪：${created.voiceId}`);
    } catch (err) {
      setMsg(`复刻失败：${err instanceof Error ? err.message : String(err)}`, true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-2xl bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 p-4 space-y-3">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-center justify-between gap-3 text-left"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <Mic className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold truncate">百炼声音复刻与自定义音色库</div>
            <div className="text-[11px] opacity-65 truncate">
              上传语音训练 · 桌面/手机双向同步 · 共 {clonedVoices.length} 个音色
            </div>
          </div>
        </div>
        <span className="px-2.5 py-1 rounded-full bg-black/5 dark:bg-white/10 text-[11px] font-medium flex items-center gap-1 shrink-0">
          {expanded ? '收起' : '展开'}
          {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </span>
      </button>

      {expanded && (
        <div className="space-y-3 pt-2 border-t border-black/5 dark:border-white/10">
          {/* Section A: Saved Custom Voice IDs */}
          <div className="rounded-xl bg-black/[0.03] dark:bg-white/[0.04] p-3 space-y-2.5">
            <div className="text-[11px] font-bold opacity-80">已生成的自定义音色（随时切换或远程删除）</div>
            <select
              value={effectiveSelectedId}
              onChange={(e) => {
                const id = e.target.value;
                setSelectedVoiceId(id);
                const found = clonedVoices.find((v) => v.id === id);
                if (found) {
                  onApplyVoice(found.model, found.id);
                  setMsg(`已应用音色 ${found.id}（${found.model}），可立即试听或保存配置`);
                }
              }}
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-neutral-900 border border-black/10 dark:border-white/10 text-xs outline-none"
            >
              {clonedVoices.length === 0 ? (
                <option value="">暂无已保存的复刻音色（点同步或下方新建）</option>
              ) : (
                clonedVoices.map((v) => (
                  <option key={v.id} value={v.id}>
                    [{v.model}] {v.label ? `${v.label} · ` : ''}{v.id} ({v.status || 'OK'})
                  </option>
                ))
              )}
            </select>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={!effectiveSelectedId || busy}
                onClick={() => {
                  const found = clonedVoices.find((v) => v.id === effectiveSelectedId);
                  if (found) {
                    onApplyVoice(found.model, found.id);
                    showToast(`已选用音色 ${found.id}`);
                  }
                }}
                className="px-3 py-1.5 rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[11px] font-semibold flex items-center gap-1 disabled:opacity-40"
              >
                <Check className="w-3.5 h-3.5" />
                选用此音色
              </button>
              <button
                type="button"
                disabled={syncing || busy}
                onClick={() => void handleSyncRemote()}
                className="px-3 py-1.5 rounded-lg bg-black/5 dark:bg-white/10 text-[11px] font-semibold flex items-center gap-1 disabled:opacity-40"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                {syncing ? '同步中…' : '同步远端音色'}
              </button>
              <button
                type="button"
                disabled={!effectiveSelectedId || busy}
                onClick={() => {
                  const found = clonedVoices.find((v) => v.id === effectiveSelectedId);
                  if (found) void handleRemoteDelete(found);
                }}
                className="px-3 py-1.5 rounded-lg bg-red-500/12 text-red-600 dark:text-red-400 text-[11px] font-semibold flex items-center gap-1 disabled:opacity-40"
              >
                <Trash2 className="w-3.5 h-3.5" />
                删除远程音色
              </button>
            </div>

            {clonedVoices.length > 0 && (
              <div className="max-h-40 overflow-y-auto space-y-1.5 pt-1">
                {clonedVoices.map((v) => (
                  <div
                    key={v.id}
                    className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10"
                  >
                    <div className="flex items-center gap-1.5 min-w-0 flex-1">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          v.status === 'OK' ? 'bg-emerald-500' : 'bg-amber-500'
                        }`}
                      />
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/12 text-amber-700 dark:text-amber-300 text-[10px] font-semibold shrink-0">
                        {v.model}
                      </span>
                      <span className="text-[11px] font-mono truncate opacity-85">{v.id}</span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedVoiceId(v.id);
                          onApplyVoice(v.model, v.id);
                          showToast(`已选用 ${v.id}`);
                        }}
                        className="px-2 py-1 rounded-md bg-black/5 dark:bg-white/10 text-[10px] font-semibold"
                      >
                        选用
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRemoteDelete(v)}
                        className="px-2 py-1 rounded-md bg-red-500/12 text-red-600 dark:text-red-400 text-[10px] font-semibold"
                      >
                        删远端
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Section B: Create New Cloned Voice */}
          <div className="rounded-xl bg-black/[0.03] dark:bg-white/[0.04] p-3 space-y-2.5">
            <div className="text-[11px] font-bold opacity-80">
              新建复刻音色（支持多选音频自动合并为 24kHz WAV，总长 ≤55 秒）
            </div>

            <select
              value={targetModel}
              onChange={(e) => setTargetModel(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-neutral-900 border border-black/10 dark:border-white/10 text-xs outline-none"
            >
              {TARGET_MODEL_OPTIONS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>

            <input
              type="text"
              maxLength={16}
              value={prefix}
              onChange={(e) => setPrefix(e.target.value)}
              placeholder="音色名称前缀（英文/数字，≤16位，如 mybook）"
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-neutral-900 border border-black/10 dark:border-white/10 text-xs outline-none"
            />

            {!qwenMode && (
              <select
                value={selectedSeafileId}
                onChange={(e) => setSelectedSeafileId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-neutral-900 border border-black/10 dark:border-white/10 text-xs outline-none"
              >
                {seafileSources.map((s) => (
                  <option key={s.id} value={s.id}>
                    复用 Seafile「{s.name}」自动上传并生成直链
                  </option>
                ))}
                <option value="">不使用 Seafile（手动填写公网 HTTPS 下载直链）</option>
              </select>
            )}

            {(qwenMode || Boolean(selectedSeafileId)) && (
              <label className="block rounded-xl border border-dashed border-amber-500/40 bg-amber-500/[0.04] px-3 py-2.5 text-center cursor-pointer">
                <input
                  type="file"
                  multiple
                  accept=".wav,.mp3,.m4a,audio/wav,audio/mpeg,audio/mp4"
                  className="hidden"
                  onChange={(e) => setSelectedFiles(Array.from(e.target.files || []))}
                />
                <div className="flex items-center justify-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
                  <Upload className="w-4 h-4" />
                  {selectedFiles.length
                    ? `已选 ${selectedFiles.length} 个音频：${selectedFiles.map((f) => f.name).join('、')}`
                    : '点击选择本地 WAV / MP3 / M4A 音频（支持多选合并）'}
                </div>
              </label>
            )}

            {!qwenMode && (
              <input
                type="url"
                value={audioUrl}
                onChange={(e) => setAudioUrl(e.target.value)}
                placeholder="公网 HTTPS 下载直链（选 Seafile 自动上传时会自动回填）"
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-neutral-900 border border-black/10 dark:border-white/10 text-xs outline-none"
              />
            )}

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCreate()}
              className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold disabled:opacity-50"
            >
              {busy ? '处理中，请稍候…' : '开始复刻并应用到当前配置'}
            </button>

            {statusText && (
              <div
                className={`text-[11px] leading-relaxed px-2.5 py-2 rounded-lg ${
                  statusErr
                    ? 'bg-red-500/10 text-red-600 dark:text-red-400'
                    : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {statusText}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
