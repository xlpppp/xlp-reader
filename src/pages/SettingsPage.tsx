import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  Cloud,
  Cpu,
  Database,
  DownloadCloud,
  Eye,
  EyeOff,
  Filter,
  FolderOpen,
  Globe,
  GripVertical,
  HardDrive,
  HardDriveUpload,
  KeyRound,
  Pencil,
  Plus,
  RefreshCw,
  ScanFace,
  Trash2,
  Type,
  Upload,
  Volume2,
} from 'lucide-react';
import pkg from '../../package.json';
import { useAppStore } from '../stores/app-store';
import { createId, formatBytes } from '../core/crypto';
import {
  createRemoteAdapter,
  fetchSeafileAuthToken,
  fetchSeafileRepos,
  MemosSource,
} from '../core/sources/remote-sources';
import { OpdsSource } from '../core/sources/opds-source';
import { ReaderBookSourceClient } from '../core/sources/reader-book-source';
import {
  DEFAULT_RESTORE_SELECTION,
  inspectFullBackup,
  listFullBackups,
  projectPortableEntries,
  restoreFullBackup,
  runFullBackup,
  syncMetadataJournal,
  type BackupIndexEntry,
  type BackupSnapshotSummary,
  type RestoreSelection,
} from '../core/sync/sync-engine';
import { RemoteTargetPickerModal } from '../components/RemoteTargetPickerModal';
import { ReadingStatsDashboard } from '../components/ReadingStatsDashboard';
import { BailianVoiceCloneCard } from '../components/BailianVoiceCloneCard';
import {
  offloadLocalCacheToRemote,
  type OffloadProgress,
} from '../core/cache/cloud-offload';
import {
  CHINESE_VOICES,
  defaultBaseUrlForProtocol,
  isQwenVcModel,
  RECOMMENDED_MODELS,
  synthesizeSpeech,
} from '../core/ai-tts/providers';
import {
  authenticateBiometric,
  clearCacheBucket,
  getCacheStats,
  readBinaryFile,
  writeBinaryFile,
} from '../core/platform/bridge';
import { APP_SKINS } from '../i18n/themes';
import type {
  AppSkinId,
  CacheStats,
  ProviderProfile,
  RemoteSourceType,
  SeafileRepoInfo,
  SourceProfile,
  SyncConflictItem,
} from '../core/types';

export const SettingsPage: React.FC = () => {
  const {
    deviceId,
    locale,
    appTheme,
    appSkin,
    recentReadingLimit,
    securityConfig,
    books,
    bookmarks,
    annotations,
    presets,
    sources,
    providers,
    activeAiProviderId,
    activeTtsProviderId,
    syncConfig,
    syncClock,
    syncBaseline,
    backupConfig,
    cleaningConfig,
    ttsPronunciationRules,
    vocabulary,
    readingStats,
    privacyConfig,
    offloadedAudioMap,
    cacheOffloadConfig,
    customFonts,
    clonedVoices,
    setLocale,
    setAppTheme,
    setAppSkin,
    setRecentReadingLimit,
    updateSecurityConfig,
    setLocked,
    setHideProtectedDirs,
    removeHiddenRemoteDir,
    applyCloudOffloadResult,
    updateCacheOffloadConfig,
    saveSource,
    deleteSource,
    reorderSources,
    getSourceSecret,
    saveProvider,
    deleteProvider,
    upsertClonedVoices,
    removeClonedVoice,
    reconcileClonedVoices,
    setActiveAiProvider,
    setActiveTtsProvider,
    getProviderSecret,
    updateSyncConfig,
    applySyncedEntries,
    updateBackupConfig,
    getBackupSecret,
    applyRestoredSnapshot,
    updateCleaningConfig,
    addCleaningRule,
    toggleCleaningRule,
    deleteCleaningRule,
    addRuleSubscription,
    refreshRuleSubscription,
    toggleRuleSubscription,
    deleteRuleSubscription,
    importCleaningRulesJson,
    saveTtsPronunciationRule,
    deleteTtsPronunciationRule,
    setDailyGoalMinutes,
    addCustomFont,
    deleteCustomFont,
    showToast,
  } = useAppStore();

  const [section, setSection] = useState<'general' | 'sources' | 'ai' | 'rules' | 'sync'>('general');

  // Target Picker modal state (shared by Sync, Backup, Cloud Font Import & Cache Offload)
  const [pickerState, setPickerState] = useState<{
    mode: 'sync' | 'backup' | 'font' | 'offload';
    source: SourceProfile;
    secret: string;
    initialRepoId?: string;
    initialDir?: string;
  } | null>(null);
  const [offloadProgress, setOffloadProgress] = useState<OffloadProgress | null>(null);
  const [showStatsDashboard, setShowStatsDashboard] = useState(false);

  const runCacheOffloadNow = async (override?: {
    source: SourceProfile;
    secret: string;
    repoId?: string;
    targetDir: string;
  }) => {
    const targetSource =
      override?.source ||
      sources.find(
        (s) => s.id === cacheOffloadConfig.sourceId && (s.type === 'seafile' || s.type === 'webdav')
      );
    if (!targetSource) {
      showToast('请先选择缓存转移目标目录');
      return;
    }
    const targetSecret = override ? override.secret : await getSourceSecret(targetSource.id);
    const repoId = override ? override.repoId : cacheOffloadConfig.repoId || targetSource.repoId;
    const targetDir = override ? override.targetDir : cacheOffloadConfig.targetDir || '/xlp-reader-cache';

    try {
      const summary = await offloadLocalCacheToRemote({
        source: targetSource,
        secret: targetSecret,
        repoId,
        targetDir,
        includeBooks: cacheOffloadConfig.includeBooks,
        includeAudio: cacheOffloadConfig.includeAudio,
        books,
        onProgress: (p) => setOffloadProgress(p),
      });
      await applyCloudOffloadResult(summary.bookUpdates, summary.audioUpdates);
      await refreshCacheStats();
      if (summary.failed > 0 && summary.booksMoved === 0 && summary.audioMoved === 0) {
        showToast(`转移失败（${summary.failed}项）：${summary.lastError || '请检查网络与目录权限'}`);
      } else {
        showToast(
          `转移完成：${summary.booksMoved} 本书 + ${summary.audioMoved} 音频，释放 ${formatBytes(summary.freedBytes)}${
            summary.failed ? `（失败 ${summary.failed}${summary.lastError ? `: ${summary.lastError}` : ''}）` : ''
          }`
        );
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '云端缓存转移失败');
    } finally {
      setOffloadProgress(null);
    }
  };

  // Content Cleaning & TTS Pronunciation rule inputs
  const [newRuleName, setNewRuleName] = useState('');
  const [newRuleMode, setNewRuleMode] = useState<'text' | 'regex'>('regex');
  const [newRulePattern, setNewRulePattern] = useState('');
  const [newRuleReplace, setNewRuleReplace] = useState('');
  const [subName, setSubName] = useState('');
  const [subUrl, setSubUrl] = useState('');
  const [subBusy, setSubBusy] = useState(false);
  const [pasteJsonOpen, setPasteJsonOpen] = useState(false);
  const [pasteJsonText, setPasteJsonText] = useState('');
  const [newPronPattern, setNewPronPattern] = useState('');
  const [newPronReplace, setNewPronReplace] = useState('');

  // Snapshot preview summary & selective restore options
  const [previewSummary, setPreviewSummary] = useState<BackupSnapshotSummary | null>(null);
  const [restoreSelection, setRestoreSelection] = useState<RestoreSelection>({
    ...DEFAULT_RESTORE_SELECTION,
  });

  // New/Edit Source form
  const [editingSourceId, setEditingSourceId] = useState<string | null>(null);
  const [srcType, setSrcType] = useState<RemoteSourceType>('seafile');
  const [srcName, setSrcName] = useState('');
  const [srcUrl, setSrcUrl] = useState('');
  const [srcRepoId, setSrcRepoId] = useState('');
  const [srcRoot, setSrcRoot] = useState('/');
  const [srcUser, setSrcUser] = useState('');
  const [srcSecret, setSrcSecret] = useState('');
  const [seafilePassword, setSeafilePassword] = useState('');
  const [readerVersion, setReaderVersion] = useState<'auto' | 'v3' | 'pro'>('auto');
  const [readerPassword, setReaderPassword] = useState('');
  const [readerSecureKey, setReaderSecureKey] = useState('');
  const [seafileRepoOptions, setSeafileRepoOptions] = useState<SeafileRepoInfo[]>([]);
  const [testingSrc, setTestingSrc] = useState(false);

  // Cache stats
  const [cacheStats, setCacheStats] = useState<CacheStats | null>(null);

  const refreshCacheStats = async () => {
    const s = await getCacheStats();
    setCacheStats(s);
  };

  useEffect(() => {
    if (section === 'general') {
      void refreshCacheStats();
    }
  }, [section]);

  const handleLoadSeafileRepos = async () => {
    if (!srcUrl.trim() || !srcSecret.trim()) {
      showToast('请先填写 Seafile 地址并换取/填入 Token');
      return;
    }
    try {
      const repos = await fetchSeafileRepos({ baseUrl: srcUrl.trim(), token: srcSecret.trim() });
      setSeafileRepoOptions(repos);
      showToast(`已读取到 ${repos.length} 个资料库`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '读取资料库失败');
    }
  };

  // New/Edit Provider form
  const [editingProviderId, setEditingProviderId] = useState<string | null>(null);
  const [provPurpose, setProvPurpose] = useState<'ai' | 'tts'>('ai');
  const [provProtocol, setProvProtocol] = useState<ProviderProfile['protocol']>('dashscope');
  const [provName, setProvName] = useState('');
  const [provUrl, setProvUrl] = useState(defaultBaseUrlForProtocol('dashscope'));
  const [provModel, setProvModel] = useState('qwen-plus');
  const [provVoice, setProvVoice] = useState('female-yujie');
  const [provKey, setProvKey] = useState('');
  const [testingVoice, setTestingVoice] = useState(false);

  // Drag-and-drop reorder state for remote sources
  const [dragSourceIdx, setDragSourceIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  // Sync & Backup state
  const [syncing, setSyncing] = useState(false);
  const [conflicts, setConflicts] = useState<SyncConflictItem[]>([]);
  const [conflictChoices, setConflictChoices] = useState<Record<string, 'local' | 'remote'>>({});
  const [backupSecretInput, setBackupSecretInput] = useState('');
  const [backupList, setBackupList] = useState<BackupIndexEntry[]>([]);
  const [backupBusy, setBackupBusy] = useState(false);

  const handleExchangeSeafileToken = async () => {
    if (!srcUrl.trim() || !srcUser.trim() || !seafilePassword) {
      showToast('请填写 Seafile 地址、账号与密码');
      return;
    }
    try {
      const { token } = await fetchSeafileAuthToken({
        baseUrl: srcUrl.trim(),
        username: srcUser.trim(),
        password: seafilePassword,
      });
      setSrcSecret(token);
      setSeafilePassword('');
      showToast('已换取 Seafile Token（密码已清空不保存）');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '换取 Token 失败');
    }
  };

  const resetSourceForm = () => {
    setEditingSourceId(null);
    setSrcName('');
    setSrcUrl('');
    setSrcRepoId('');
    setSrcRoot('/');
    setSrcUser('');
    setSrcSecret('');
    setSeafilePassword('');
    setReaderVersion('auto');
    setReaderPassword('');
    setReaderSecureKey('');
    setSeafileRepoOptions([]);
  };

  const handleStartEditSource = async (profile: SourceProfile) => {
    setEditingSourceId(profile.id);
    setSrcType(profile.type);
    setSrcName(profile.name);
    setSrcUrl(profile.baseUrl);
    setSrcRepoId(profile.repoId || '');
    setSrcRoot(profile.rootPath || '/');
    setSrcUser(profile.username || '');
    setReaderVersion(profile.readerVersion || 'auto');
    setSeafilePassword('');
    setReaderPassword('');
    setReaderSecureKey('');
    const savedSecret = await getSourceSecret(profile.id);
    setSrcSecret(savedSecret || '');
    showToast(`正在编辑「${profile.name}」`);
  };

  const handleLoginReaderToken = async () => {
    if (!srcUrl.trim() || !readerPassword) {
      showToast('请先填写阅读书源地址和密码');
      return;
    }
    try {
      const client = new ReaderBookSourceClient({
        baseUrl: srcUrl.trim(),
        version: readerVersion,
      });
      const res = await client.login({
        username: srcUser.trim(),
        password: readerPassword,
        secureKey: readerSecureKey.trim() || undefined,
      });
      setSrcSecret(res.accessToken);
      setReaderVersion(res.version);
      setReaderPassword('');
      setReaderSecureKey('');
      showToast(`已换取 Reader (${res.version}) Token（密码已清空）`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '登录换取 Token 失败');
    }
  };

  const handleSaveSource = async () => {
    if (!srcName.trim() || !srcUrl.trim()) {
      showToast('请填写文件源名称和服务器地址');
      return;
    }
    const existing = editingSourceId ? sources.find((s) => s.id === editingSourceId) : undefined;
    const profile: SourceProfile = {
      id: existing?.id || createId('src'),
      name: srcName.trim(),
      type: srcType,
      baseUrl: srcUrl.trim(),
      repoId: srcType === 'seafile' ? srcRepoId.trim() : undefined,
      rootPath: srcRoot.trim() || '/',
      username: srcUser.trim() || undefined,
      readerVersion: srcType === 'reader' ? readerVersion : undefined,
      favoriteDirs: existing?.favoriteDirs,
      fileOrigins: existing?.fileOrigins,
      updatedAt: new Date().toISOString(),
    };
    await saveSource(profile, srcSecret);
    resetSourceForm();
    showToast(existing ? '已更新文件源配置' : '已保存文件源（凭据已存入安全存储）');
  };

  const handleTestSource = async (profile: SourceProfile) => {
    setTestingSrc(true);
    try {
      const secret = await getSourceSecret(profile.id);
      if (profile.type === 'memos') {
        const list = await new MemosSource({ baseUrl: profile.baseUrl, token: secret }).list();
        showToast(`连接成功！读取到 ${list.length} 条 Memo`);
      } else if (profile.type === 'opds') {
        const feed = await new OpdsSource({
          baseUrl: profile.baseUrl,
          username: profile.username,
          password: secret,
        }).fetchFeed();
        showToast(`OPDS 连接成功！「${feed.title}」共 ${feed.entries.length} 条目`);
      } else if (profile.type === 'reader') {
        const client = new ReaderBookSourceClient({
          baseUrl: profile.baseUrl,
          version: profile.readerVersion || 'auto',
          accessToken: secret,
        });
        const list = await client.getBookSources();
        showToast(`连接成功！读取到 ${list.length} 个可用阅读书源`);
      } else if (profile.type === 'seafile' && !profile.repoId) {
        const repos = await fetchSeafileRepos({ baseUrl: profile.baseUrl, token: secret });
        showToast(`连接成功！共可访问 ${repos.length} 个资料库`);
      } else {
        const list = await createRemoteAdapter(profile, secret).list('/');
        showToast(`连接成功！根目录共 ${list.length} 项`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '连接测试失败');
    } finally {
      setTestingSrc(false);
    }
  };

  const handleReuseKey = async (fromProviderId: string) => {
    if (!fromProviderId) return;
    const key = await getProviderSecret(fromProviderId);
    if (key) {
      setProvKey(key);
      showToast('已复用该配置的 API Key');
    } else {
      showToast('所选配置未保存 API Key');
    }
  };

  const resetProviderForm = () => {
    setEditingProviderId(null);
    setProvName('');
    setProvKey('');
  };

  const handleStartEditProvider = async (profile: ProviderProfile) => {
    setEditingProviderId(profile.id);
    setProvPurpose(profile.purpose);
    setProvProtocol(profile.protocol);
    setProvName(profile.name);
    setProvUrl(profile.baseUrl || defaultBaseUrlForProtocol(profile.protocol));
    setProvModel(profile.model);
    setProvVoice(profile.voice || CHINESE_VOICES[profile.protocol]?.[0]?.id || '');
    const savedKey = await getProviderSecret(profile.id);
    setProvKey(savedKey || '');
    showToast(`正在编辑「${profile.name}」`);
  };

  const handleSaveProvider = async () => {
    if (!provName.trim() || !provModel.trim()) {
      showToast('请填写配置名称和模型名称');
      return;
    }
    const existing = editingProviderId
      ? providers.find((p) => p.id === editingProviderId)
      : undefined;
    const profile: ProviderProfile = {
      id: existing?.id || createId('prov'),
      name: provName.trim(),
      purpose: provPurpose,
      protocol: provProtocol,
      baseUrl: provUrl.trim() || defaultBaseUrlForProtocol(provProtocol),
      model: provModel.trim(),
      voice: provPurpose === 'tts' ? provVoice : undefined,
      speed: existing?.speed ?? 1.0,
      format: existing?.format || (provProtocol === 'gemini-tts' ? 'wav' : 'mp3'),
      updatedAt: new Date().toISOString(),
    };
    await saveProvider(profile, provKey);
    resetProviderForm();
    showToast(existing ? '已更新 AI / 语音配置' : '已保存 AI / 语音配置');
  };

  const handlePreviewVoice = async (savedProfile?: ProviderProfile) => {
    if (!savedProfile && provPurpose !== 'tts') return;
    setTestingVoice(true);
    try {
      const targetProfile: ProviderProfile = savedProfile || {
        id: 'preview',
        name: 'preview',
        purpose: 'tts',
        protocol: provProtocol,
        baseUrl: provUrl.trim() || defaultBaseUrlForProtocol(provProtocol),
        model: provModel.trim(),
        voice: provVoice,
        speed: 1.0,
        format: provProtocol === 'gemini-tts' ? 'wav' : 'mp3',
        updatedAt: new Date().toISOString(),
      };
      const apiKey = savedProfile ? await getProviderSecret(savedProfile.id) : provKey;
      const result = await synthesizeSpeech({
        profile: targetProfile,
        apiKey,
        text: '你好，这是 Xlp Reader 移动端语音试听测试。',
      });
      const copy = new Uint8Array(result.bytes.byteLength);
      copy.set(result.bytes);
      const url = URL.createObjectURL(new Blob([copy], { type: result.mimeType }));
      const audio = new Audio(url);
      audio.onended = () => URL.revokeObjectURL(url);
      await audio.play();
      showToast('试听成功');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '语音试听失败');
    } finally {
      setTestingVoice(false);
    }
  };

  const handleRunSync = async (resolved?: Record<string, 'local' | 'remote'>) => {
    const src = sources.find(
      (s) => s.id === syncConfig.sourceId && (s.type === 'seafile' || s.type === 'webdav')
    );
    if (!src) {
      showToast('请先选择一个 Seafile 或 WebDAV 文件源作为同步目标');
      return;
    }
    setSyncing(true);
    try {
      const secret = await getSourceSecret(src.id);
      const adapter = createRemoteAdapter(
        src,
        secret,
        undefined,
        src.type === 'seafile' ? syncConfig.repoId || src.repoId : undefined
      );
      const localEntries = projectPortableEntries(
        { deviceId, books, bookmarks, annotations, presets, cleaningConfig },
        {
          shelf: syncConfig.syncShelf,
          progress: syncConfig.syncProgress,
          bookmarks: syncConfig.syncBookmarks,
          annotations: syncConfig.syncAnnotations,
          classifications: syncConfig.syncClassifications,
          presets: syncConfig.syncPresets,
          cleaningRules: syncConfig.syncCleaningRules,
        }
      );

      const { result, mergedEntries, nextClock } = await syncMetadataJournal({
        adapter,
        directory: syncConfig.syncDir,
        deviceId,
        localEntries,
        baselineClock: syncClock,
        baselineEntries: syncBaseline,
        resolvedChoices: resolved,
      });

      if (result.conflicts.length > 0) {
        setConflicts(result.conflicts);
        showToast(`检测到 ${result.conflicts.length} 项并发冲突，请手工选择保留版本`);
      } else {
        setConflicts([]);
        setConflictChoices({});
        applySyncedEntries(mergedEntries, nextClock);
        showToast(`同步完成：拉取 ${result.pulled} 项，推送 ${result.pushed} 项`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '同步失败');
    } finally {
      setSyncing(false);
    }
  };

  const resolveBackupSourceAndSecret = async (): Promise<{
    profile: SourceProfile;
    secret: string;
    repoIdOverride?: string;
  }> => {
    if (backupConfig.sourceMode !== 'custom' && backupConfig.sourceId) {
      const reused = sources.find(
        (s) => s.id === backupConfig.sourceId && (s.type === 'seafile' || s.type === 'webdav')
      );
      if (reused) {
        const secret = await getSourceSecret(reused.id);
        return {
          profile: reused,
          secret,
          repoIdOverride:
            reused.type === 'seafile' ? backupConfig.repoId || reused.repoId : undefined,
        };
      }
    }
    if (!backupConfig.baseUrl) throw new Error('请先选择要复用的文件源或填写自定义备份服务器地址');
    const secret = backupSecretInput.trim() || (await getBackupSecret());
    if (backupSecretInput.trim()) {
      await updateBackupConfig({}, backupSecretInput.trim());
    }
    return {
      profile: {
        id: '__custom__',
        name: '自定义备份源',
        type: backupConfig.type,
        baseUrl: backupConfig.baseUrl,
        repoId: backupConfig.repoId,
        rootPath: backupConfig.rootPath,
        username: backupConfig.username,
        updatedAt: '',
      },
      secret,
      repoIdOverride: backupConfig.type === 'seafile' ? backupConfig.repoId : undefined,
    };
  };

  const getBackupAdapter = async () => {
    const { profile, secret, repoIdOverride } = await resolveBackupSourceAndSecret();
    return createRemoteAdapter(profile, secret, undefined, repoIdOverride);
  };

  const handleOpenSyncPicker = async () => {
    const src = sources.find(
      (s) => s.id === syncConfig.sourceId && (s.type === 'seafile' || s.type === 'webdav')
    );
    if (!src) {
      showToast('请先在上方选择一个 Seafile 或 WebDAV 文件源');
      return;
    }
    const secret = await getSourceSecret(src.id);
    setPickerState({
      mode: 'sync',
      source: src,
      secret,
      initialRepoId: syncConfig.repoId || src.repoId || '',
      initialDir: syncConfig.syncDir || '/',
    });
  };

  const handleOpenBackupPicker = async () => {
    try {
      const { profile, secret, repoIdOverride } = await resolveBackupSourceAndSecret();
      setPickerState({
        mode: 'backup',
        source: profile,
        secret,
        initialRepoId: repoIdOverride || '',
        initialDir: backupConfig.backupDir || '/',
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : '请先配置备份文件源');
    }
  };

  const handleFullBackupNow = async () => {
    setBackupBusy(true);
    try {
      const adapter = await getBackupAdapter();
      const secrets: Record<string, string> = {};
      for (const s of sources) {
        const sec = await getSourceSecret(s.id);
        if (sec) secrets[`source:${s.id}`] = sec;
      }
      for (const p of providers) {
        const sec = await getProviderSecret(p.id);
        if (sec) secrets[`provider:${p.id}`] = sec;
      }
      const entry = await runFullBackup({
        adapter,
        config: backupConfig,
        snapshot: {
          schema: 1,
          app: 'xlp-reader-mobile',
          createdAt: new Date().toISOString(),
          books,
          bookmarks,
          annotations,
          presets,
          sources,
          providers,
          cleaningConfig,
          ttsPronunciationRules,
          vocabulary,
          readingStats,
          customFonts,
          clonedVoices,
          secrets,
        },
        readBookBytes: (id) => readBinaryFile(`books/${id}.bin`),
        readFontBytes: (id) => readBinaryFile(`fonts/${id}.bin`),
      });
      await updateBackupConfig({ lastBackupAt: entry.createdAt });
      showToast(`全量备份成功：${entry.fileName}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '全量备份失败');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleListBackups = async () => {
    setBackupBusy(true);
    try {
      const adapter = await getBackupAdapter();
      const list = await listFullBackups(adapter, backupConfig.backupDir);
      setBackupList(list);
      setPreviewSummary(null);
      showToast(`共发现 ${list.length} 个云端备份快照`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '读取备份列表失败');
    } finally {
      setBackupBusy(false);
    }
  };

  const handlePreviewSnapshot = async (fileName: string) => {
    setBackupBusy(true);
    try {
      const adapter = await getBackupAdapter();
      const summary = await inspectFullBackup({
        adapter,
        backupDir: backupConfig.backupDir,
        fileName,
      });
      setPreviewSummary(summary);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '预览快照失败');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleRestoreSnapshot = async (
    fileName: string,
    mode: 'merge' | 'overwrite' = 'merge',
    selection: RestoreSelection = restoreSelection
  ) => {
    const modeLabel = mode === 'merge' ? '合并恢复（保留更新的本机进度）' : '覆盖恢复';
    if (!window.confirm(`确认以「${modeLabel}」方式从快照 ${fileName} 还原所选内容？`)) return;
    setBackupBusy(true);
    try {
      const adapter = await getBackupAdapter();
      const { snapshot, downloadedBooks, downloadedFonts } = await restoreFullBackup({
        adapter,
        backupDir: backupConfig.backupDir,
        fileName,
        selection,
        hasBookBytes: async (id) => (await readBinaryFile(`books/${id}.bin`)) !== null,
        writeBookBytes: (id, bytes) => writeBinaryFile(`books/${id}.bin`, bytes),
        hasFontBytes: async (id) => customFonts.some((f) => f.id === id),
        writeFontBytes: async (font, bytes) => {
          await addCustomFont(font.fileName || `${font.name}.ttf`, bytes);
        },
      });
      await applyRestoredSnapshot(snapshot, mode, selection);
      showToast(
        `还原完成！书籍 ${selection.books ? snapshot.books?.length || 0 : 0}（下载 ${downloadedBooks}）、字体 ${downloadedFonts}、净化规则 ${selection.rules ? snapshot.cleaningConfig?.rules?.length || 0 : 0}、源 ${selection.sources ? snapshot.sources?.length || 0 : 0}、AI/语音 ${selection.providers ? snapshot.providers?.length || 0 : 0}`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : '恢复备份失败');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleImportFontFile = async (files: FileList | null) => {
    if (!files || !files.length) return;
    const file = files[0];
    if (!/\.(ttf|otf|woff2)$/i.test(file.name)) {
      showToast('仅支持 .ttf / .otf / .woff2 字体文件');
      return;
    }
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const rec = await addCustomFont(file.name, bytes);
      showToast(`已导入字体「${rec.name}」，可在阅读排版中选择`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '字体导入失败');
    }
  };

  const todayKey = new Date().toISOString().slice(0, 10);
  const todayMinutes = Math.round((readingStats.daily[todayKey]?.seconds || 0) / 60);
  const totalHours = (readingStats.totalSeconds / 3600).toFixed(1);
  const goalPct = Math.min(100, Math.round((todayMinutes / Math.max(1, readingStats.dailyGoalMinutes)) * 100));

  return (
    <div className="flex flex-col h-full app-shell-bg">
      <header className="pt-safe px-5 pb-3">
        <h1 className="text-2xl font-bold tracking-tight">设置中心</h1>
        <p className="text-xs opacity-60">v{pkg.version} · 支持多阅读书源 (v3/Pro)</p>
      </header>

      {/* Section Tabs */}
      <div className="px-5 pb-3 flex items-center gap-2 overflow-x-auto">
        {(
          [
            { id: 'general', label: '外观与统计', icon: Globe },
            { id: 'sources', label: '远程文件源', icon: Cloud },
            { id: 'ai', label: 'AI 与语音', icon: Cpu },
            { id: 'rules', label: '净化与发音', icon: Filter },
            { id: 'sync', label: '同步与备份', icon: RefreshCw },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium shrink-0 transition ${
                active
                  ? 'bg-neutral-900 text-white dark:bg-amber-500 dark:text-neutral-950'
                  : 'bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      <main className="flex-1 overflow-y-auto px-5 pb-28 space-y-4">
        {/* General: Appearance, Skins, Biometric Lock & Cache */}
        {section === 'general' && (
          <div className="space-y-4">
            <section className="rounded-2xl app-card border p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">界面语言</span>
                <div className="flex gap-1.5">
                  {(['zh-CN', 'en'] as const).map((l) => (
                    <button
                      key={l}
                      type="button"
                      onClick={() => setLocale(l)}
                      className={`px-3 py-1 rounded-lg text-xs ${
                        locale === l ? 'bg-amber-600 text-white' : 'bg-black/5 dark:bg-white/10'
                      }`}
                    >
                      {l === 'zh-CN' ? '简体中文' : 'English'}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-black/5 dark:border-white/10">
                <span className="text-sm font-medium">外观模式</span>
                <div className="flex gap-1.5">
                  {(['system', 'light', 'dark'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setAppTheme(m)}
                      className={`px-3 py-1 rounded-lg text-xs ${
                        appTheme === m ? 'bg-amber-600 text-white' : 'bg-black/5 dark:bg-white/10'
                      }`}
                    >
                      {m === 'system' ? '跟随系统' : m === 'light' ? '浅色' : '深色'}
                    </button>
                  ))}
                </div>
              </div>
              <div className="pt-2 border-t border-black/5 dark:border-white/10 space-y-2">
                <div className="text-xs font-medium opacity-75">界面风格主题（6 套配色）</div>
                <div className="grid grid-cols-3 gap-2">
                  {(Object.keys(APP_SKINS) as AppSkinId[]).map((id) => {
                    const spec = APP_SKINS[id];
                    const active = appSkin === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setAppSkin(id)}
                        className={`flex items-center gap-2 p-2 rounded-xl border text-xs transition ${
                          active
                            ? 'border-amber-500 ring-2 ring-amber-500/25 font-semibold'
                            : 'border-black/10 dark:border-white/10'
                        }`}
                      >
                        <span
                          className="w-5 h-5 rounded-full border border-black/15 shrink-0"
                          style={{ background: spec.swatch }}
                        />
                        <span className="truncate">{spec.nameZh}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-black/5 dark:border-white/10 text-xs">
                <div>
                  <div className="font-medium">首页「继续阅读」展示数量</div>
                  <div className="text-[10px] opacity-60">支持左右滑动切换最近阅读的 Top {recentReadingLimit} 本</div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <input
                    type="range"
                    min={1}
                    max={10}
                    step={1}
                    value={recentReadingLimit}
                    onChange={(e) => setRecentReadingLimit(Number(e.target.value))}
                    className="w-24 accent-amber-600"
                  />
                  <span className="w-5 text-right font-bold tabular-nums text-amber-600">
                    {recentReadingLimit}
                  </span>
                </div>
              </div>
            </section>

            {/* Biometric Lock (Face ID / Android Biometric) */}
            <section className="rounded-2xl app-card border p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ScanFace className="w-4 h-4 text-amber-600" />
                  <div>
                    <div className="text-sm font-semibold">面容 / 指纹应用锁</div>
                    <div className="text-[11px] opacity-60">
                      支持 iOS Face ID / Touch ID 与 Android 生物识别
                    </div>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={securityConfig.biometricLockEnabled}
                  onChange={async (e) => {
                    const enable = e.target.checked;
                    if (enable) {
                      const auth = await authenticateBiometric('验证身份以开启应用生物识别锁');
                      if (!auth.success) {
                        showToast(auth.error || '身份验证未通过，未开启锁定');
                        return;
                      }
                    }
                    updateSecurityConfig({ biometricLockEnabled: enable });
                    showToast(enable ? '已开启面容 / 指纹锁定' : '已关闭应用锁定');
                  }}
                  className="w-5 h-5 accent-amber-600"
                />
              </div>
              {securityConfig.biometricLockEnabled && (
                <div className="flex items-center justify-between pt-2 border-t border-black/5 dark:border-white/10 text-xs">
                  <span>立即测试锁屏</span>
                  <button
                    type="button"
                    onClick={() => setLocked(true)}
                    className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-medium"
                  >
                    立即锁定
                  </button>
                </div>
              )}

              {/* Hidden Remote Directories Privacy Toggle */}
              <div className="pt-3 border-t border-black/5 dark:border-white/10 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5 pr-3">
                    <EyeOff className="w-5 h-5 text-amber-600 shrink-0" />
                    <div>
                      <div className="text-sm font-semibold">隐藏私密远程目录（无痕模式）</div>
                      <div className="text-[11px] opacity-60">
                        默认开启隐藏：涉及目录在文件源、书架、进度、历史与统计中均完全无痕迹；关闭后全部恢复
                      </div>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={privacyConfig.hideProtectedDirs}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setHideProtectedDirs(next);
                      showToast(
                        next
                          ? '已开启无痕隐藏，私密目录与关联图书已隐藏'
                          : '已关闭隐藏，私密目录与关联图书已全部恢复显示'
                      );
                    }}
                    className="w-5 h-5 accent-amber-600 shrink-0"
                  />
                </div>

                {!privacyConfig.hideProtectedDirs && (
                  <div className="space-y-2.5 pt-1">
                    <div className="space-y-1.5">
                      <div className="text-[11px] opacity-65">
                        已标记隐藏目录（{privacyConfig.hiddenDirs.length} 项 · 在「文件源」目录行点击隐藏图标可快速添加）
                      </div>
                      {privacyConfig.hiddenDirs.length === 0 ? (
                        <div className="text-[11px] opacity-50 py-1">暂未标记任何隐藏目录</div>
                      ) : (
                        privacyConfig.hiddenDirs.map((rule) => (
                          <div
                            key={rule.id}
                            className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="font-medium truncate">{rule.dirPath}</div>
                              <div className="text-[10px] opacity-60 truncate">
                                {rule.sourceName}
                                {rule.repoName ? ` · ${rule.repoName}` : ''}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                removeHiddenRemoteDir(rule.id);
                                showToast(`已移除隐藏规则：${rule.dirPath}`);
                              }}
                              className="p-1.5 text-rose-500 shrink-0"
                              title="取消隐藏此目录"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))
                      )}
                    </div>

                    {/* Hidden Imported Books Management */}
                    {books.some((b) => b.hidden) && (
                      <div className="space-y-1.5 pt-1 border-t border-black/5 dark:border-white/10">
                        <div className="text-[11px] opacity-65">
                          已隐藏的导入图书（{books.filter((b) => b.hidden).length} 本 · 在阅读页顶部栏可设置隐藏）
                        </div>
                        {books
                          .filter((b) => b.hidden)
                          .map((b) => (
                            <div
                              key={b.id}
                              className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="font-medium truncate">{b.title}</div>
                                <div className="text-[10px] opacity-60 truncate">{b.author || b.fileName}</div>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  useAppStore.getState().updateBookMeta(b.id, { hidden: false });
                                  showToast(`已取消隐藏《${b.title}》`);
                                }}
                                className="px-2 py-1 rounded-lg bg-amber-500/15 text-amber-600 text-[11px] font-medium shrink-0"
                              >
                                取消隐藏
                              </button>
                            </div>
                          ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </section>

            {/* Local Cache & Cleanup */}
            <section className="rounded-2xl app-card border p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <HardDrive className="w-4 h-4 text-amber-600" />
                  <span className="text-sm font-semibold">本地缓存管理</span>
                </div>
                <button
                  type="button"
                  onClick={() => void refreshCacheStats()}
                  className="text-xs text-amber-600 font-medium"
                >
                  刷新统计
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center text-xs">
                <div className="p-2.5 rounded-xl bg-black/5 dark:bg-white/5">
                  <div className="opacity-60 text-[10px]">听书音频缓存</div>
                  <div className="font-bold mt-0.5">{formatBytes(cacheStats?.audioBytes || 0)}</div>
                  <div className="text-[10px] opacity-50">{cacheStats?.audioCount || 0} 项</div>
                </div>
                <div className="p-2.5 rounded-xl bg-black/5 dark:bg-white/5">
                  <div className="opacity-60 text-[10px]">临时缓存</div>
                  <div className="font-bold mt-0.5">{formatBytes(cacheStats?.tempBytes || 0)}</div>
                  <div className="text-[10px] opacity-50">{cacheStats?.tempCount || 0} 项</div>
                </div>
                <div className="p-2.5 rounded-xl bg-black/5 dark:bg-white/5">
                  <div className="opacity-60 text-[10px]">本地原书</div>
                  <div className="font-bold mt-0.5">{formatBytes(cacheStats?.booksBytes || 0)}</div>
                  <div className="text-[10px] opacity-50">{cacheStats?.booksCount || 0} 本</div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await clearCacheBucket('audio');
                    await clearCacheBucket('temp');
                    await refreshCacheStats();
                    showToast('已清理听书音频与临时缓存');
                  }}
                  className="py-2 rounded-xl bg-black/5 dark:bg-white/10 text-xs font-medium"
                >
                  清理音频与临时缓存
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (!window.confirm('确认清理所有本地原书缓存？（书架记录、封面与阅读进度会保留，可从云端重新下载）')) {
                      return;
                    }
                    await clearCacheBucket('books');
                    await refreshCacheStats();
                    showToast('已清理本地原书缓存');
                  }}
                  className="py-2 rounded-xl bg-rose-500/10 text-rose-600 text-xs font-medium"
                >
                  清理原书缓存
                </button>
              </div>

              {/* One-Click Offload Local Cache (Books & TTS Audio) to Seafile / WebDAV */}
              <div className="pt-3 border-t border-black/5 dark:border-white/10 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold flex items-center gap-1.5">
                    <HardDriveUpload className="w-4 h-4 text-amber-600" />
                    一键转移至 Seafile / WebDAV
                  </span>
                  <span className="text-[10px] opacity-60">
                    已云端托管 {books.filter((b) => b.cloudOffload).length} 书 ·{' '}
                    {Object.keys(offloadedAudioMap).length} 音频
                  </span>
                </div>
                <div className="text-[11px] opacity-65">
                  转移后释放手机存储空间，书架与进度正常显示；打开未在本地的图书或听书音频时自动从云端按需提取。
                </div>
                <div className="flex items-center gap-4">
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={cacheOffloadConfig.includeBooks}
                      onChange={(e) => updateCacheOffloadConfig({ includeBooks: e.target.checked })}
                      className="accent-amber-600"
                    />
                    本地图书原件
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={cacheOffloadConfig.includeAudio}
                      onChange={(e) => updateCacheOffloadConfig({ includeAudio: e.target.checked })}
                      className="accent-amber-600"
                    />
                    听书音频缓存
                  </label>
                </div>

                {/* Saved target directory display */}
                {cacheOffloadConfig.sourceId && (
                  <div className="px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 flex items-center justify-between gap-2 text-[11px]">
                    <div className="min-w-0">
                      <div className="font-medium truncate">
                        目标：{cacheOffloadConfig.sourceName || '已选远程源'}
                        {cacheOffloadConfig.repoName ? ` · ${cacheOffloadConfig.repoName}` : ''}
                      </div>
                      <div className="font-mono opacity-65 truncate">
                        {cacheOffloadConfig.targetDir || '/xlp-reader-cache'}
                      </div>
                      {cacheOffloadConfig.lastOffloadAt && (
                        <div className="opacity-50 mt-0.5">
                          上次转移：{new Date(cacheOffloadConfig.lastOffloadAt).toLocaleString()}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={Boolean(offloadProgress)}
                      onClick={async () => {
                        const remoteSources = sources.filter(
                          (s) => s.type === 'seafile' || s.type === 'webdav'
                        );
                        if (!remoteSources.length) {
                          showToast('请先在「文件源」配置 Seafile 或 WebDAV 源');
                          return;
                        }
                        const current =
                          remoteSources.find((s) => s.id === cacheOffloadConfig.sourceId) ||
                          remoteSources[0];
                        const sec = await getSourceSecret(current.id);
                        setPickerState({
                          mode: 'offload',
                          source: current,
                          secret: sec,
                          initialRepoId: cacheOffloadConfig.repoId || current.repoId || '',
                          initialDir: cacheOffloadConfig.targetDir || '/xlp-reader-cache',
                        });
                      }}
                      className="px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-600 font-semibold shrink-0"
                    >
                      更改目录
                    </button>
                  </div>
                )}

                {/* Auto-offload toggle & interval (reusing 10 backup intervals) */}
                <div className="flex items-center justify-between gap-2 text-xs">
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={Boolean(cacheOffloadConfig.autoEnabled)}
                      onChange={(e) => {
                        if (e.target.checked && !cacheOffloadConfig.sourceId) {
                          showToast('请先选择一次缓存转移目标目录后再开启自动转移');
                          return;
                        }
                        updateCacheOffloadConfig({ autoEnabled: e.target.checked });
                      }}
                      className="accent-amber-600"
                    />
                    <span>定时自动转移缓存</span>
                  </label>
                  <select
                    value={cacheOffloadConfig.autoIntervalMinutes || 1440}
                    onChange={(e) =>
                      updateCacheOffloadConfig({
                        autoIntervalMinutes: Number(e.target.value) || 1440,
                      })
                    }
                    className="px-2.5 py-1.5 rounded-xl bg-black/5 dark:bg-white/10 text-xs outline-none"
                  >
                    <option value={30}>每 30 分钟</option>
                    <option value={60}>每 1 小时</option>
                    <option value={180}>每 3 小时</option>
                    <option value={360}>每 6 小时</option>
                    <option value={720}>每 12 小时</option>
                    <option value={1440}>每 24 小时</option>
                    <option value={4320}>每 3 天</option>
                    <option value={7200}>每 5 天</option>
                    <option value={10080}>每 7 天</option>
                    <option value={43200}>每 30 天</option>
                  </select>
                </div>

                {offloadProgress && (
                  <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-medium text-amber-700 dark:text-amber-300">
                      <span className="truncate">{offloadProgress.currentLabel}</span>
                      <span className="tabular-nums shrink-0">
                        {offloadProgress.current}/{offloadProgress.total}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                      <div
                        className="h-full bg-amber-600 rounded-full transition-all"
                        style={{
                          width: `${Math.round(
                            (offloadProgress.current / Math.max(1, offloadProgress.total)) * 100
                          )}%`,
                        }}
                      />
                    </div>
                  </div>
                )}
                <button
                  type="button"
                  disabled={
                    Boolean(offloadProgress) ||
                    (!cacheOffloadConfig.includeBooks && !cacheOffloadConfig.includeAudio)
                  }
                  onClick={async () => {
                    if (cacheOffloadConfig.sourceId) {
                      await runCacheOffloadNow();
                      return;
                    }
                    const remoteSources = sources.filter(
                      (s) => s.type === 'seafile' || s.type === 'webdav'
                    );
                    if (!remoteSources.length) {
                      showToast('请先在「文件源」配置 Seafile 或 WebDAV 源');
                      return;
                    }
                    const first = remoteSources[0];
                    const sec = await getSourceSecret(first.id);
                    setPickerState({
                      mode: 'offload',
                      source: first,
                      secret: sec,
                      initialRepoId: first.repoId || '',
                      initialDir: '/xlp-reader-cache',
                    });
                  }}
                  className="w-full py-2.5 rounded-xl bg-amber-600 text-white font-semibold disabled:opacity-50"
                >
                  {offloadProgress
                    ? '正在转移至云端...'
                    : cacheOffloadConfig.sourceId
                      ? '立即一键转移缓存'
                      : '初次选择远程目录并转移'}
                </button>
              </div>
            </section>

            {/* Reading Stats Dashboard (B3) */}
            <section className="rounded-2xl app-card border p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-amber-600" />
                  <h2 className="text-sm font-bold">阅读统计与每日目标</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowStatsDashboard(true)}
                  className="px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-600 text-[11px] font-semibold"
                >
                  日/周/月/年看板
                </button>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span>今日阅读 {todayMinutes} / {readingStats.dailyGoalMinutes} 分钟</span>
                  <span className="font-semibold text-amber-600">{goalPct}%</span>
                </div>
                <div className="h-2 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                  <div className="h-full bg-amber-600 transition-all" style={{ width: `${goalPct}%` }} />
                </div>
              </div>
              <div className="flex items-center justify-between text-xs pt-1">
                <span className="opacity-70">每日目标（分钟）</span>
                <div className="flex items-center gap-1.5">
                  {[15, 30, 60, 90].map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setDailyGoalMinutes(m)}
                      className={`px-2 py-1 rounded-lg ${
                        readingStats.dailyGoalMinutes === m
                          ? 'bg-amber-600 text-white'
                          : 'bg-black/5 dark:bg-white/10'
                      }`}
                    >
                      {m}m
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {/* Custom Fonts Import (D3: Local + Seafile/WebDAV Cloud Browser) */}
            <section className="rounded-2xl app-card border p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Type className="w-4 h-4 text-amber-600 shrink-0" />
                  <h2 className="text-sm font-bold truncate">自定义字体（.ttf / .otf / .woff2）</h2>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={async () => {
                      const remoteSources = sources.filter(
                        (s) => s.type === 'seafile' || s.type === 'webdav'
                      );
                      if (remoteSources.length === 0) {
                        showToast('请先在「远程文件源」中添加 Seafile 或 WebDAV');
                        return;
                      }
                      const first = remoteSources[0];
                      const sec = await getSourceSecret(first.id);
                      setPickerState({
                        mode: 'font',
                        source: first,
                        secret: sec,
                        initialRepoId: first.repoId || '',
                        initialDir: '/',
                      });
                    }}
                    className="p-2 rounded-full app-card border active:scale-95 transition"
                    aria-label="从云端文件源提取字体"
                    title="从 Seafile / WebDAV 提取字体"
                  >
                    <DownloadCloud className="w-4 h-4 text-amber-600" />
                  </button>
                  <label
                    className="p-2 rounded-full bg-amber-600 text-white active:scale-95 transition cursor-pointer inline-flex items-center justify-center"
                    aria-label="本地导入字体"
                    title="从本地导入字体"
                  >
                    <Upload className="w-4 h-4" />
                    <input
                      type="file"
                      accept=".ttf,.otf,.woff2"
                      className="hidden"
                      onChange={(e) => {
                        void handleImportFontFile(e.target.files);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>
              </div>
              {customFonts.length === 0 ? (
                <div className="text-xs opacity-60">暂未导入自定义字体，导入后可在阅读排版面板中选用。</div>
              ) : (
                <div className="space-y-2">
                  {customFonts.map((f) => (
                    <div
                      key={f.id}
                      className="flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl bg-black/5 dark:bg-white/5 border border-black/5 dark:border-white/5"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div
                          style={{ fontFamily: `"${f.name}"` }}
                          className="text-sm font-semibold truncate leading-snug"
                        >
                          {f.name}
                        </div>
                        <div className="text-[10px] opacity-55 font-mono truncate">
                          {f.fileName} · {f.format.toUpperCase()}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void deleteCustomFont(f.id)}
                        className="p-1.5 rounded-lg text-neutral-400 hover:text-rose-500 shrink-0"
                        aria-label="删除字体"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-2xl app-card border p-4 text-xs opacity-70 space-y-1">
              <div className="font-semibold">设备标识</div>
              <div className="font-mono">{deviceId}</div>
            </section>
          </div>
        )}

        {/* Remote File Sources */}
        {section === 'sources' && (
          <div className="space-y-4">
            <section className="rounded-2xl app-card border p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold">
                  {editingSourceId ? `编辑远程文件源` : '添加远程文件源'}
                </h2>
                {editingSourceId && (
                  <button
                    type="button"
                    onClick={resetSourceForm}
                    className="text-xs text-amber-600 font-medium"
                  >
                    取消编辑
                  </button>
                )}
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {(
                  [
                    ['seafile', 'Seafile'],
                    ['webdav', 'WebDAV'],
                    ['memos', 'Memos'],
                    ['opds', 'OPDS'],
                    ['reader', '阅读书源'],
                  ] as const
                ).map(([tp, label]) => (
                  <button
                    key={tp}
                    type="button"
                    onClick={() => setSrcType(tp)}
                    className={`py-2 px-1 rounded-xl text-[11px] font-semibold border whitespace-nowrap ${
                      srcType === tp
                        ? 'border-amber-500 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                        : 'border-black/10 dark:border-white/10'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={srcName}
                onChange={(e) => setSrcName(e.target.value)}
                placeholder="显示名称（如：家里 Seafile 书库）"
                className="w-full px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs outline-none"
              />
              <input
                type="url"
                value={srcUrl}
                onChange={(e) => setSrcUrl(e.target.value)}
                placeholder="服务器 HTTPS 地址（如 https://cloud.example.com）"
                className="w-full px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs outline-none"
              />
              {srcType === 'reader' && (
                <div className="space-y-2">
                  <select
                    value={readerVersion}
                    onChange={(e) => setReaderVersion(e.target.value as 'auto' | 'v3' | 'pro')}
                    className="w-full px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs outline-none"
                  >
                    <option value="auto">协议版本：自动探测（兼容 v3 & Pro 1.2+）</option>
                    <option value="v3">旧版 v3.x（如 v3.2.14 /reader3/*）</option>
                    <option value="pro">新版 Pro 1.2+（/api/v1/* Bearer）</option>
                  </select>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={srcUser}
                      onChange={(e) => setSrcUser(e.target.value)}
                      placeholder="登录账号（单用户可留空）"
                      className="px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs outline-none"
                    />
                    <input
                      type="password"
                      value={readerPassword}
                      onChange={(e) => setReaderPassword(e.target.value)}
                      placeholder="登录密码（换 Token 后清空）"
                      className="px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs outline-none"
                    />
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="password"
                      value={readerSecureKey}
                      onChange={(e) => setReaderSecureKey(e.target.value)}
                      placeholder="独立管理密码 / SecureKey（可选，V3 单用户用）"
                      className="flex-1 px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => void handleLoginReaderToken()}
                      className="px-3 py-2 rounded-xl bg-amber-500/15 text-amber-600 text-xs font-semibold whitespace-nowrap shrink-0"
                    >
                      登录换 Token
                    </button>
                  </div>
                </div>
              )}
              {srcType === 'seafile' && (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={srcUser}
                      onChange={(e) => setSrcUser(e.target.value)}
                      placeholder="账号（换 Token 用）"
                      className="px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs outline-none"
                    />
                    <input
                      type="password"
                      value={seafilePassword}
                      onChange={(e) => setSeafilePassword(e.target.value)}
                      placeholder="密码（不保存）"
                      className="px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs outline-none"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => void handleExchangeSeafileToken()}
                      className="py-2 rounded-xl bg-sky-600/15 text-sky-700 dark:text-sky-300 text-xs font-semibold"
                    >
                      账密换取 Token
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleLoadSeafileRepos()}
                      className="py-2 rounded-xl bg-amber-600/15 text-amber-700 dark:text-amber-300 text-xs font-semibold flex items-center justify-center gap-1"
                    >
                      <Database className="w-3.5 h-3.5" />
                      列出全部资料库
                    </button>
                  </div>
                  {seafileRepoOptions.length > 0 && (
                    <select
                      value={srcRepoId}
                      onChange={(e) => {
                        const id = e.target.value;
                        setSrcRepoId(id);
                        const found = seafileRepoOptions.find((r) => r.id === id);
                        if (found && !srcName.trim()) setSrcName(`Seafile · ${found.name}`);
                      }}
                      className="w-full px-3 py-2 rounded-xl bg-amber-500/10 text-xs outline-none"
                    >
                      <option value="">不限定（在文件源页自由浏览全部资料库）</option>
                      {seafileRepoOptions.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name} ({formatBytes(r.size)})
                        </option>
                      ))}
                    </select>
                  )}
                  <input
                    type="text"
                    value={srcRepoId}
                    onChange={(e) => setSrcRepoId(e.target.value)}
                    placeholder="指定 Repo ID（留空则可在文件源页列出全部资料库）"
                    className="w-full px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs outline-none"
                  />
                </>
              )}
              {srcType === 'webdav' && (
                <input
                  type="text"
                  value={srcUser}
                  onChange={(e) => setSrcUser(e.target.value)}
                  placeholder="WebDAV 用户名"
                  className="w-full px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs outline-none"
                />
              )}
              <input
                type="password"
                value={srcSecret}
                onChange={(e) => setSrcSecret(e.target.value)}
                placeholder={
                  srcType === 'webdav' ? 'WebDAV 密码' : srcType === 'memos' ? 'Memos Access Token (PAT)' : 'Seafile API Token'
                }
                className="w-full px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs outline-none"
              />
              {srcType !== 'memos' && (
                <input
                  type="text"
                  value={srcRoot}
                  onChange={(e) => setSrcRoot(e.target.value)}
                  placeholder="根目录路径（默认 /）"
                  className="w-full px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs outline-none"
                />
              )}
              <button
                type="button"
                onClick={() => void handleSaveSource()}
                className="w-full py-2.5 rounded-xl bg-amber-600 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                {editingSourceId ? '保存修改' : '保存文件源'}
              </button>
            </section>

            {/* Existing Sources (drag handle supports touch & mouse reorder) */}
            {sources.length > 1 && (
              <div className="text-[11px] opacity-60 px-1">
                按住左侧拖拽图标可拖动排序文件源
              </div>
            )}
            <div className="space-y-2">
              {sources.map((s, idx) => (
                <div
                  key={s.id}
                  data-source-idx={idx}
                  draggable
                  onDragStart={() => {
                    setDragSourceIdx(idx);
                    setDragOverIdx(idx);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (dragOverIdx !== idx) setDragOverIdx(idx);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragSourceIdx !== null && dragSourceIdx !== idx) {
                      reorderSources(dragSourceIdx, idx);
                    }
                    setDragSourceIdx(null);
                    setDragOverIdx(null);
                  }}
                  onDragEnd={() => {
                    setDragSourceIdx(null);
                    setDragOverIdx(null);
                  }}
                  className={`p-3.5 rounded-2xl app-card border flex items-center justify-between gap-2 transition ${
                    dragOverIdx === idx && dragSourceIdx !== null && dragSourceIdx !== idx
                      ? 'ring-2 ring-amber-500 border-amber-500'
                      : ''
                  } ${dragSourceIdx === idx ? 'opacity-60' : ''}`}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <div
                      className="p-1 -ml-1 text-neutral-400 cursor-grab active:cursor-grabbing touch-none shrink-0"
                      aria-label="拖动排序"
                      title="按住拖动排序"
                      onTouchStart={() => {
                        setDragSourceIdx(idx);
                        setDragOverIdx(idx);
                      }}
                      onTouchMove={(e) => {
                        const touch = e.touches[0];
                        if (!touch) return;
                        const el = document.elementFromPoint(touch.clientX, touch.clientY);
                        const row = el?.closest('[data-source-idx]') as HTMLElement | null;
                        if (row) {
                          const targetIdx = Number(row.dataset.sourceIdx);
                          if (Number.isInteger(targetIdx) && targetIdx !== dragOverIdx) {
                            setDragOverIdx(targetIdx);
                          }
                        }
                      }}
                      onTouchEnd={() => {
                        if (
                          dragSourceIdx !== null &&
                          dragOverIdx !== null &&
                          dragSourceIdx !== dragOverIdx
                        ) {
                          reorderSources(dragSourceIdx, dragOverIdx);
                        }
                        setDragSourceIdx(null);
                        setDragOverIdx(null);
                      }}
                    >
                      <GripVertical className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold truncate">{s.name}</div>
                      <div className="text-[11px] opacity-60 truncate">
                        {s.type.toUpperCase()} · {s.baseUrl}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleStartEditSource(s)}
                      className="p-1.5 rounded-lg bg-black/5 dark:bg-white/10"
                      aria-label="编辑文件源"
                      title="编辑"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={testingSrc}
                      onClick={() => void handleTestSource(s)}
                      className="px-2.5 py-1.5 rounded-lg bg-black/5 dark:bg-white/10 text-xs"
                    >
                      测试
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (editingSourceId === s.id) resetSourceForm();
                        void deleteSource(s.id);
                      }}
                      className="p-1.5 opacity-55 hover:text-red-500"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* AI & TTS Providers */}
        {section === 'ai' && (
          <div className="space-y-4">
            <section className="rounded-2xl bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold">
                  {editingProviderId ? '编辑 AI / 语音合成配置' : '新增 AI / 语音合成配置'}
                </h2>
                {editingProviderId && (
                  <button
                    type="button"
                    onClick={resetProviderForm}
                    className="text-xs text-amber-600 font-medium"
                  >
                    取消编辑
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(['ai', 'tts'] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => {
                      setProvPurpose(p);
                      const defaultProto = p === 'ai' ? 'dashscope' : 'dashscope-minimax';
                      setProvProtocol(defaultProto);
                      setProvUrl(defaultBaseUrlForProtocol(defaultProto));
                      setProvModel(RECOMMENDED_MODELS[defaultProto][0]);
                      setProvVoice(CHINESE_VOICES[defaultProto]?.[0]?.id || '');
                    }}
                    className={`py-2 rounded-xl text-xs font-semibold border ${
                      provPurpose === p
                        ? 'border-amber-500 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                        : 'border-black/10 dark:border-white/10'
                    }`}
                  >
                    {p === 'ai' ? '文本分析 AI' : '语音合成 TTS'}
                  </button>
                ))}
              </div>

              <select
                value={provProtocol}
                onChange={(e) => {
                  const proto = e.target.value as ProviderProfile['protocol'];
                  setProvProtocol(proto);
                  setProvUrl(defaultBaseUrlForProtocol(proto));
                  setProvModel(RECOMMENDED_MODELS[proto]?.[0] || '');
                  setProvVoice(CHINESE_VOICES[proto]?.[0]?.id || '');
                }}
                className="w-full px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs outline-none"
              >
                {provPurpose === 'ai' ? (
                  <>
                    <option value="dashscope">阿里云百炼 (Qwen4 / Qwen-Plus)</option>
                    <option value="deepseek">DeepSeek 原生 (含思维链)</option>
                    <option value="gemini">Google Gemini</option>
                    <option value="openai">OpenAI 兼容接口</option>
                  </>
                ) : (
                  <>
                    <option value="dashscope-minimax">阿里云百炼 MiniMax (speech-2.8-turbo/hd)</option>
                    <option value="dashscope-cosyvoice">阿里云百炼 CosyVoice (v3.5 / v3 含复刻)</option>
                    <option value="dashscope-qwen-tts">阿里云百炼 Qwen3-TTS (含声音复刻 VC)</option>
                    <option value="gemini-tts">Google Gemini TTS</option>
                    <option value="openai-tts">OpenAI 兼容 / 本地大模型 TTS</option>
                    <option value="system">本机系统语音 (免费离线)</option>
                  </>
                )}
              </select>

              <input
                type="text"
                value={provName}
                onChange={(e) => setProvName(e.target.value)}
                placeholder="配置名称（如：百炼 MiniMax 听书）"
                className="w-full px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs outline-none"
              />

              {provProtocol !== 'system' && (
                <input
                  type="url"
                  value={provUrl}
                  onChange={(e) => setProvUrl(e.target.value)}
                  placeholder="API Base URL"
                  className="w-full px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs outline-none"
                />
              )}

              <div className="space-y-1">
                <input
                  type="text"
                  value={provModel}
                  onChange={(e) => setProvModel(e.target.value)}
                  placeholder="模型名称"
                  className="w-full px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs outline-none"
                />
                <div className="flex flex-wrap gap-1.5">
                  {(RECOMMENDED_MODELS[provProtocol] || []).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setProvModel(m)}
                      className="px-2 py-0.5 rounded-md bg-black/5 dark:bg-white/10 text-[10px]"
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              {provPurpose === 'tts' && (
                <div className="space-y-1.5">
                  <input
                    type="text"
                    value={provVoice}
                    onChange={(e) => setProvVoice(e.target.value)}
                    placeholder="音色 ID（可从下方下拉选择预置或已复刻音色）"
                    className="w-full px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs outline-none"
                  />
                  {((CHINESE_VOICES[provProtocol]?.length || 0) > 0 || clonedVoices.length > 0) && (
                    <select
                      value={provVoice}
                      onChange={(e) => setProvVoice(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs outline-none"
                    >
                      <option value="">— 下拉选择预置或已复刻音色 —</option>
                      {(provProtocol === 'dashscope-cosyvoice' || provProtocol === 'dashscope-qwen-tts') &&
                        clonedVoices
                          .filter((v) => !provModel || v.model === provModel)
                          .map((v) => (
                            <option key={`vc:${v.id}`} value={v.id}>
                              ★ 复刻 · {v.label ? `${v.label} · ` : ''}{v.id}
                            </option>
                          ))}
                      {(CHINESE_VOICES[provProtocol] || []).map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}

              {provProtocol !== 'system' && (
                <div className="space-y-2">
                  {providers.length > 0 && (
                    <div className="flex items-center gap-2">
                      <KeyRound className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <select
                        defaultValue=""
                        onChange={(e) => void handleReuseKey(e.target.value)}
                        className="flex-1 px-2.5 py-1.5 rounded-lg bg-amber-500/10 text-xs outline-none"
                      >
                        <option value="">从已有配置一键复用 API Key...</option>
                        {providers.map((p) => (
                          <option key={p.id} value={p.id}>
                            复用「{p.name}」的密钥
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <input
                    type="text"
                    autoComplete="off"
                    spellCheck={false}
                    value={provKey}
                    onChange={(e) => setProvKey(e.target.value)}
                    placeholder="API Key（明文显示，可直接编辑，存入原生安全存储）"
                    className="w-full px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs outline-none"
                  />
                </div>
              )}

              <div className="flex gap-2">
                {provPurpose === 'tts' && provProtocol !== 'system' && (
                  <button
                    type="button"
                    disabled={testingVoice}
                    onClick={() => void handlePreviewVoice()}
                    className="px-4 py-2.5 rounded-xl bg-black/5 dark:bg-white/10 text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Volume2 className="w-4 h-4" />
                    {testingVoice ? '试听中...' : '试听音色'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleSaveProvider()}
                  className="flex-1 py-2.5 rounded-xl bg-amber-600 text-white text-xs font-semibold"
                >
                  {editingProviderId ? '保存修改' : '保存配置'}
                </button>
              </div>
            </section>

            {/* Bailian Voice Cloning & Saved Custom Voices (Bidirectional Sync with Desktop) */}
            <BailianVoiceCloneCard
              apiKey={provKey}
              seafileSources={sources.filter((s) => s.type === 'seafile')}
              getSourceSecret={getSourceSecret}
              clonedVoices={clonedVoices}
              onUpsertVoices={upsertClonedVoices}
              onRemoveVoice={removeClonedVoice}
              onReconcileVoices={reconcileClonedVoices}
              onApplyVoice={(model, voiceId) => {
                const proto: ProviderProfile['protocol'] = isQwenVcModel(model)
                  ? 'dashscope-qwen-tts'
                  : 'dashscope-cosyvoice';
                setProvPurpose('tts');
                setProvProtocol(proto);
                setProvUrl(defaultBaseUrlForProtocol(proto));
                setProvModel(model);
                setProvVoice(voiceId);
              }}
              showToast={showToast}
            />

            {/* Saved Providers */}
            <div className="space-y-2">
              {providers.map((p) => {
                const isActive =
                  (p.purpose === 'ai' && activeAiProviderId === p.id) ||
                  (p.purpose === 'tts' && activeTtsProviderId === p.id);
                return (
                  <div
                    key={p.id}
                    className="p-3.5 rounded-2xl bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold truncate">
                        {p.name}{' '}
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/10 uppercase">
                          {p.purpose}
                        </span>
                      </div>
                      <div className="text-[11px] text-neutral-500 truncate">
                        {p.protocol} · {p.model} {p.voice ? `· ${p.voice}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleStartEditProvider(p)}
                        className="p-1.5 rounded-lg bg-black/5 dark:bg-white/10"
                        aria-label="编辑配置"
                        title="编辑配置"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      {p.purpose === 'tts' && p.protocol !== 'system' && (
                        <button
                          type="button"
                          disabled={testingVoice}
                          onClick={() => void handlePreviewVoice(p)}
                          className="px-2 py-1 rounded-lg bg-black/5 dark:bg-white/10 text-xs"
                          title="试听该语音配置"
                        >
                          试听
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          p.purpose === 'ai' ? setActiveAiProvider(p.id) : setActiveTtsProvider(p.id)
                        }
                        className={`px-2.5 py-1 rounded-lg text-xs ${
                          isActive ? 'bg-amber-600 text-white' : 'bg-black/5 dark:bg-white/10'
                        }`}
                      >
                        {isActive ? '使用中' : '设为默认'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (editingProviderId === p.id) resetProviderForm();
                          void deleteProvider(p.id);
                        }}
                        className="p-1.5 text-neutral-400 hover:text-red-500"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Content Cleaning (A2) & TTS Pronunciation Dictionary (B4) */}
        {section === 'rules' && (
          <div className="space-y-4">
            <section className="rounded-2xl app-card border p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-bold">正文净化引擎（广告过滤 / 多空行合并 / 繁简转换）</h2>
                  <p className="text-[11px] opacity-60">无损原文件，同时作用于阅读展示与 TTS 朗读</p>
                </div>
                <input
                  type="checkbox"
                  checked={cleaningConfig.enabled}
                  onChange={(e) => updateCleaningConfig({ enabled: e.target.checked })}
                  className="w-4 h-4 accent-amber-600"
                />
              </div>

              <label className="flex items-center justify-between text-xs pt-2 border-t border-black/5 dark:border-white/10">
                <span>多空行合并（超过 3 个及以上空行合并为 2 个）</span>
                <input
                  type="checkbox"
                  checked={cleaningConfig.collapseBlankLines}
                  onChange={(e) => updateCleaningConfig({ collapseBlankLines: e.target.checked })}
                  className="w-4 h-4 accent-amber-600"
                />
              </label>

              <div className="flex items-center justify-between text-xs">
                <span>简繁转换（离线）</span>
                <div className="flex gap-1.5">
                  {(
                    [
                      ['none', '关闭'],
                      ['t2s', '繁→简'],
                      ['s2t', '简→繁'],
                    ] as const
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => updateCleaningConfig({ scriptConversion: mode })}
                      className={`px-2.5 py-1 rounded-lg ${
                        cleaningConfig.scriptConversion === mode
                          ? 'bg-amber-600 text-white'
                          : 'bg-black/5 dark:bg-white/10'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-2 border-t border-black/5 dark:border-white/10 space-y-2">
                <div className="text-xs font-semibold">新增自定义过滤/替换规则</div>
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={newRuleName}
                    onChange={(e) => setNewRuleName(e.target.value)}
                    placeholder="规则名称"
                    className="col-span-2 px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs outline-none"
                  />
                  <select
                    value={newRuleMode}
                    onChange={(e) => setNewRuleMode(e.target.value as 'text' | 'regex')}
                    className="px-2 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs outline-none"
                  >
                    <option value="regex">正则</option>
                    <option value="text">文本</option>
                  </select>
                </div>
                <input
                  type="text"
                  value={newRulePattern}
                  onChange={(e) => setNewRulePattern(e.target.value)}
                  placeholder="匹配内容或正则表达式"
                  className="w-full px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs font-mono outline-none"
                />
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newRuleReplace}
                    onChange={(e) => setNewRuleReplace(e.target.value)}
                    placeholder="替换为（留空表示删除）"
                    className="flex-1 px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newRulePattern.trim()) return;
                      addCleaningRule({
                        name: newRuleName.trim() || '自定义规则',
                        enabled: true,
                        mode: newRuleMode,
                        pattern: newRulePattern,
                        flags: 'gm',
                        replacement: newRuleReplace,
                        scope: 'global',
                      });
                      setNewRuleName('');
                      setNewRulePattern('');
                      setNewRuleReplace('');
                      showToast('已添加过滤规则');
                    }}
                    className="px-4 py-2 rounded-xl bg-amber-600 text-white text-xs font-semibold shrink-0"
                  >
                    添加
                  </button>
                </div>
              </div>

              <div className="space-y-1.5 pt-2">
                {cleaningConfig.rules.map((r) => (
                  <div
                    key={r.id}
                    className="p-2.5 rounded-xl bg-black/5 dark:bg-white/5 flex items-center justify-between gap-2 text-xs"
                  >
                    <label className="flex items-center gap-2 min-w-0 flex-1">
                      <input
                        type="checkbox"
                        checked={r.enabled}
                        onChange={() => toggleCleaningRule(r.id)}
                        className="accent-amber-600 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="font-medium truncate">
                          {r.name}{' '}
                          <span className="text-[10px] opacity-60 uppercase">[{r.mode}]</span>
                        </div>
                        <div className="text-[10px] font-mono opacity-60 truncate">{r.pattern}</div>
                      </div>
                    </label>
                    {!r.builtin && (
                      <button
                        type="button"
                        onClick={() => deleteCleaningRule(r.id)}
                        className="p-1 text-neutral-400 hover:text-rose-500 shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>

            {/* Rule Subscriptions & Import (Legado / 阅读 / 千阅 / JSON) */}
            <section className="rounded-2xl app-card border p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold">净化规则库订阅与导入（千阅 / 阅读 Legado / JSON）</h2>
                  <p className="text-[11px] opacity-60">
                    自动识别阅读（Legado）、千阅及通用 JSON 替换规则库
                  </p>
                </div>
                {(cleaningConfig.subscriptions || []).length > 0 && (
                  <button
                    type="button"
                    disabled={subBusy}
                    onClick={async () => {
                      setSubBusy(true);
                      let ok = 0;
                      for (const s of cleaningConfig.subscriptions || []) {
                        try {
                          await refreshRuleSubscription(s.id);
                          ok++;
                        } catch {
                          // individual error stored on sub.lastError
                        }
                      }
                      setSubBusy(false);
                      showToast(`已完成订阅更新：成功 ${ok}/${(cleaningConfig.subscriptions || []).length} 个`);
                    }}
                    className="px-2.5 py-1.5 rounded-xl bg-amber-500/15 text-amber-600 text-xs font-semibold shrink-0"
                  >
                    {subBusy ? '更新中...' : '全部更新'}
                  </button>
                )}
              </div>

              <div className="space-y-2">
                <input
                  type="text"
                  value={subName}
                  onChange={(e) => setSubName(e.target.value)}
                  placeholder="订阅名称（如：千阅净化库 / 阅读精选规则）"
                  className="w-full px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs outline-none"
                />
                <div className="flex gap-2">
                  <input
                    type="url"
                    value={subUrl}
                    onChange={(e) => setSubUrl(e.target.value)}
                    placeholder="规则库订阅地址（https://.../replaceRule.json）"
                    className="flex-1 px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs outline-none"
                  />
                  <button
                    type="button"
                    disabled={subBusy || !subUrl.trim()}
                    onClick={async () => {
                      setSubBusy(true);
                      try {
                        const res = await addRuleSubscription(subName, subUrl);
                        setSubName('');
                        setSubUrl('');
                        showToast(`订阅成功（${res.format}）：导入 ${res.count} 条规则`);
                      } catch (err) {
                        showToast(err instanceof Error ? err.message : '拉取规则订阅失败');
                      } finally {
                        setSubBusy(false);
                      }
                    }}
                    className="px-3.5 py-2 rounded-xl bg-amber-600 text-white text-xs font-semibold shrink-0 disabled:opacity-40"
                  >
                    {subBusy ? '拉取中...' : '添加订阅'}
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <label className="flex-1 py-2 rounded-xl bg-black/5 dark:bg-white/10 text-xs font-medium text-center cursor-pointer">
                  导入本地 JSON 规则文件
                  <input
                    type="file"
                    accept=".json,.txt"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      try {
                        const text = await f.text();
                        const res = importCleaningRulesJson(text, f.name.replace(/\.[^.]+$/, ''));
                        showToast(`导入成功（${res.format}）：${res.count} 条规则`);
                      } catch (err) {
                        showToast(err instanceof Error ? err.message : '导入失败');
                      }
                      e.target.value = '';
                    }}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => setPasteJsonOpen((v) => !v)}
                  className="px-3 py-2 rounded-xl bg-black/5 dark:bg-white/10 text-xs font-medium"
                >
                  粘贴 JSON
                </button>
              </div>

              {pasteJsonOpen && (
                <div className="space-y-2">
                  <textarea
                    rows={4}
                    value={pasteJsonText}
                    onChange={(e) => setPasteJsonText(e.target.value)}
                    placeholder="粘贴阅读（Legado）、千阅或 JSON 规则数组..."
                    className="w-full p-2.5 rounded-xl bg-black/5 dark:bg-white/5 text-xs font-mono outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        const res = importCleaningRulesJson(pasteJsonText, '粘贴导入');
                        setPasteJsonText('');
                        setPasteJsonOpen(false);
                        showToast(`已导入 ${res.count} 条规则（${res.format}）`);
                      } catch (err) {
                        showToast(err instanceof Error ? err.message : 'JSON 解析失败');
                      }
                    }}
                    className="w-full py-2 rounded-xl bg-amber-600 text-white text-xs font-semibold"
                  >
                    解析并导入规则
                  </button>
                </div>
              )}

              {(cleaningConfig.subscriptions || []).length > 0 && (
                <div className="space-y-1.5 pt-1">
                  {(cleaningConfig.subscriptions || []).map((sub) => (
                    <div
                      key={sub.id}
                      className="p-2.5 rounded-xl bg-black/5 dark:bg-white/5 flex items-center justify-between gap-2 text-xs"
                    >
                      <label className="flex items-center gap-2 min-w-0 flex-1">
                        <input
                          type="checkbox"
                          checked={sub.enabled}
                          onChange={() => toggleRuleSubscription(sub.id)}
                          className="accent-amber-600 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="font-semibold truncate">
                            {sub.name}{' '}
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 uppercase">
                              {sub.format} · {sub.ruleCount}条
                            </span>
                          </div>
                          <div className="text-[10px] opacity-60 truncate">{sub.url}</div>
                          {sub.lastError && (
                            <div className="text-[10px] text-rose-500 truncate">{sub.lastError}</div>
                          )}
                        </div>
                      </label>
                      <button
                        type="button"
                        disabled={subBusy}
                        onClick={async () => {
                          setSubBusy(true);
                          try {
                            const res = await refreshRuleSubscription(sub.id);
                            showToast(`已更新「${sub.name}」：${res.count} 条规则`);
                          } catch (err) {
                            showToast(err instanceof Error ? err.message : '更新失败');
                          } finally {
                            setSubBusy(false);
                          }
                        }}
                        className="p-1.5 rounded-lg bg-black/5 dark:bg-white/10 shrink-0"
                        title="更新此订阅"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${subBusy ? 'animate-spin' : ''}`} />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteRuleSubscription(sub.id)}
                        className="p-1.5 text-neutral-400 hover:text-rose-500 shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* TTS Pronunciation Dictionary (B4) */}
            <section className="rounded-2xl app-card border p-4 space-y-3">
              <div>
                <h2 className="text-sm font-bold">听书发音替换词典（多音字 / 专有名词）</h2>
                <p className="text-[11px] opacity-60">仅在 TTS 合成朗读时生效，不改变页面显示正文</p>
              </div>
              <div className="grid grid-cols-5 gap-2">
                <input
                  type="text"
                  value={newPronPattern}
                  onChange={(e) => setNewPronPattern(e.target.value)}
                  placeholder="原词（如 长乐）"
                  className="col-span-2 px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs outline-none"
                />
                <input
                  type="text"
                  value={newPronReplace}
                  onChange={(e) => setNewPronReplace(e.target.value)}
                  placeholder="读音（如 常乐）"
                  className="col-span-2 px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newPronPattern.trim() || !newPronReplace.trim()) return;
                    saveTtsPronunciationRule({
                      pattern: newPronPattern.trim(),
                      replacement: newPronReplace.trim(),
                      enabled: true,
                    });
                    setNewPronPattern('');
                    setNewPronReplace('');
                    showToast('已添加发音规则');
                  }}
                  className="rounded-xl bg-amber-600 text-white text-xs font-semibold"
                >
                  添加
                </button>
              </div>
              {ttsPronunciationRules.length > 0 && (
                <div className="space-y-1.5">
                  {ttsPronunciationRules.map((pr) => (
                    <div
                      key={pr.id}
                      className="flex items-center justify-between p-2.5 rounded-xl bg-black/5 dark:bg-white/5 text-xs"
                    >
                      <span>
                        <span className="font-semibold">{pr.pattern}</span> →{' '}
                        <span className="text-amber-600">{pr.replacement}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => deleteTtsPronunciationRule(pr.id)}
                        className="p-1 text-neutral-400 hover:text-rose-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* Sync & Full Backup */}
        {section === 'sync' && (
          <div className="space-y-4">
            {/* Incremental Journal Sync */}
            <section className="rounded-2xl bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold">跨端增量同步（进度 / 书签 / 批注 / 规则）</h2>
                {syncConfig.lastSyncedAt && (
                  <span className="text-[10px] text-neutral-500">
                    上次：{syncConfig.lastSyncedAt.slice(0, 16).replace('T', ' ')}
                  </span>
                )}
              </div>
              <select
                value={syncConfig.sourceId}
                onChange={(e) => {
                  const chosen = sources.find((s) => s.id === e.target.value);
                  updateSyncConfig({
                    sourceId: e.target.value,
                    repoId: chosen?.type === 'seafile' ? chosen.repoId || '' : '',
                    repoName: '',
                  });
                }}
                className="w-full px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs outline-none"
              >
                <option value="">选择同步用远程文件源 (Seafile / WebDAV)...</option>
                {sources
                  .filter((s) => s.type === 'seafile' || s.type === 'webdav')
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.type.toUpperCase()})
                    </option>
                  ))}
              </select>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={syncConfig.syncDir}
                  onChange={(e) => updateSyncConfig({ syncDir: e.target.value })}
                  placeholder="专用同步目录（如 /xlp-reader-sync）"
                  className="flex-1 px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs outline-none"
                />
                <button
                  type="button"
                  onClick={() => void handleOpenSyncPicker()}
                  className="px-3 py-2 rounded-xl bg-amber-500/15 text-amber-600 text-xs font-semibold flex items-center gap-1 shrink-0"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  浏览选库/目录
                </button>
              </div>
              {syncConfig.repoId && (
                <div className="text-[11px] opacity-70 px-1">
                  目标资料库：{syncConfig.repoName || syncConfig.repoId}
                </div>
              )}
              <div className="grid grid-cols-2 gap-2 text-xs">
                {(
                  [
                    ['syncShelf', '本地书架（含封面与状态）'],
                    ['syncProgress', '阅读进度'],
                    ['syncBookmarks', '书签'],
                    ['syncAnnotations', '批注笔记'],
                    ['syncClassifications', '收藏与分类'],
                    ['syncPresets', '排版预设'],
                    ['syncCleaningRules', '广告过滤与净化规则'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(syncConfig[key])}
                      onChange={(e) => updateSyncConfig({ [key]: e.target.checked })}
                      className="accent-amber-600"
                    />
                    {label}
                  </label>
                ))}
              </div>
              <button
                type="button"
                disabled={syncing}
                onClick={() => void handleRunSync()}
                className="w-full py-2.5 rounded-xl bg-amber-600 text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
                {syncing ? '正在同步...' : '立即执行跨端增量同步'}
              </button>

              {/* Conflict Resolution UI */}
              {conflicts.length > 0 && (
                <div className="pt-3 border-t border-black/10 dark:border-white/10 space-y-2.5">
                  <div className="text-xs font-bold text-rose-500">
                    发现 {conflicts.length} 项并发冲突，请手工选择保留版本：
                  </div>
                  {conflicts.map((c) => (
                    <div
                      key={c.key}
                      className="p-3 rounded-xl bg-black/5 dark:bg-white/5 text-xs space-y-2"
                    >
                      <div className="font-mono text-[11px] truncate">{c.key}</div>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setConflictChoices((prev) => ({ ...prev, [c.key]: 'local' }))
                          }
                          className={`p-2 rounded-lg border text-left ${
                            conflictChoices[c.key] === 'local'
                              ? 'border-amber-500 bg-amber-500/15'
                              : 'border-black/10 dark:border-white/10'
                          }`}
                        >
                          <div className="font-semibold">保留本机</div>
                          <div className="text-[10px] opacity-70 truncate">
                            {JSON.stringify(c.localValue)}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConflictChoices((prev) => ({ ...prev, [c.key]: 'remote' }))
                          }
                          className={`p-2 rounded-lg border text-left ${
                            conflictChoices[c.key] === 'remote'
                              ? 'border-amber-500 bg-amber-500/15'
                              : 'border-black/10 dark:border-white/10'
                          }`}
                        >
                          <div className="font-semibold">采用远端</div>
                          <div className="text-[10px] opacity-70 truncate">
                            {JSON.stringify(c.remoteValue)}
                          </div>
                        </button>
                      </div>
                    </div>
                  ))}
                  <button
                    type="button"
                    disabled={conflicts.some((c) => !conflictChoices[c.key])}
                    onClick={() => void handleRunSync(conflictChoices)}
                    className="w-full py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold disabled:opacity-40"
                  >
                    确认冲突选择并完成同步
                  </button>
                </div>
              )}
            </section>

            {/* Full Backup & Restore */}
            <section className="rounded-2xl bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold truncate">全量备份与一键恢复</h2>
                <div className="flex gap-1 text-[11px] shrink-0">
                  <button
                    type="button"
                    onClick={() => void updateBackupConfig({ sourceMode: 'reuse' })}
                    className={`px-2.5 py-1 rounded-lg whitespace-nowrap ${
                      backupConfig.sourceMode !== 'custom'
                        ? 'bg-amber-600 text-white'
                        : 'bg-black/5 dark:bg-white/10'
                    }`}
                  >
                    复用源
                  </button>
                  <button
                    type="button"
                    onClick={() => void updateBackupConfig({ sourceMode: 'custom' })}
                    className={`px-2.5 py-1 rounded-lg whitespace-nowrap ${
                      backupConfig.sourceMode === 'custom'
                        ? 'bg-amber-600 text-white'
                        : 'bg-black/5 dark:bg-white/10'
                    }`}
                  >
                    自定义
                  </button>
                </div>
              </div>

              {backupConfig.sourceMode !== 'custom' ? (
                <div className="space-y-2">
                  <select
                    value={backupConfig.sourceId || ''}
                    onChange={(e) => {
                      const chosen = sources.find((s) => s.id === e.target.value);
                      void updateBackupConfig({
                        sourceMode: 'reuse',
                        sourceId: e.target.value,
                        type: chosen?.type === 'webdav' ? 'webdav' : 'seafile',
                        baseUrl: chosen?.baseUrl || '',
                        repoId: chosen?.repoId || '',
                        repoName: '',
                      });
                    }}
                    className="w-full px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs outline-none"
                  >
                    <option value="">选择要复用的远程文件源 (Seafile / WebDAV)...</option>
                    {sources
                      .filter((s) => s.type === 'seafile' || s.type === 'webdav')
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.type.toUpperCase()})
                        </option>
                      ))}
                  </select>
                  {backupConfig.repoId && (
                    <div className="text-[11px] opacity-70 px-1">
                      备份资料库：{backupConfig.repoName || backupConfig.repoId}
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    {(['seafile', 'webdav'] as const).map((tp) => (
                      <button
                        key={tp}
                        type="button"
                        onClick={() => void updateBackupConfig({ type: tp })}
                        className={`py-1.5 rounded-xl text-xs font-semibold border ${
                          backupConfig.type === tp
                            ? 'border-amber-500 bg-amber-500/10'
                            : 'border-black/10 dark:border-white/10'
                        }`}
                      >
                        {tp.toUpperCase()}
                      </button>
                    ))}
                  </div>
                  <input
                    type="url"
                    value={backupConfig.baseUrl}
                    onChange={(e) => void updateBackupConfig({ baseUrl: e.target.value })}
                    placeholder="备份服务器 HTTPS 地址"
                    className="w-full px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs outline-none"
                  />
                  {backupConfig.type === 'seafile' ? (
                    <input
                      type="text"
                      value={backupConfig.repoId}
                      onChange={(e) => void updateBackupConfig({ repoId: e.target.value })}
                      placeholder="Seafile Repo ID（可点击下方浏览选库）"
                      className="w-full px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs outline-none"
                    />
                  ) : (
                    <input
                      type="text"
                      value={backupConfig.username}
                      onChange={(e) => void updateBackupConfig({ username: e.target.value })}
                      placeholder="WebDAV 用户名"
                      className="w-full px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs outline-none"
                    />
                  )}
                  <input
                    type="password"
                    value={backupSecretInput}
                    onChange={(e) => setBackupSecretInput(e.target.value)}
                    placeholder="Token / 密码（留空则使用已保存凭据）"
                    className="w-full px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs outline-none"
                  />
                </>
              )}

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={backupConfig.backupDir}
                  onChange={(e) => void updateBackupConfig({ backupDir: e.target.value })}
                  placeholder="备份目录（默认 /xlp-reader-backup）"
                  className="flex-1 px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs outline-none"
                />
                <button
                  type="button"
                  onClick={() => void handleOpenBackupPicker()}
                  className="px-3 py-2 rounded-xl bg-amber-500/15 text-amber-600 text-xs font-semibold flex items-center gap-1 shrink-0"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  浏览选库/目录
                </button>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={Boolean(backupConfig.autoEnabled)}
                    onChange={(e) => void updateBackupConfig({ autoEnabled: e.target.checked })}
                    className="accent-amber-600"
                  />
                  <span>定时自动备份</span>
                </label>
                <select
                  value={backupConfig.autoIntervalMinutes || 30}
                  onChange={(e) =>
                    void updateBackupConfig({ autoIntervalMinutes: Number(e.target.value) || 30 })
                  }
                  className="px-2.5 py-1.5 rounded-xl bg-black/5 dark:bg-white/10 text-xs outline-none"
                >
                  <option value={30}>每 30 分钟</option>
                  <option value={60}>每 1 小时</option>
                  <option value={180}>每 3 小时</option>
                  <option value={360}>每 6 小时</option>
                  <option value={720}>每 12 小时</option>
                  <option value={1440}>每 24 小时</option>
                  <option value={4320}>每 3 天</option>
                  <option value={7200}>每 5 天</option>
                  <option value={10080}>每 7 天</option>
                  <option value={43200}>每 30 天</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={backupBusy}
                  onClick={() => void handleFullBackupNow()}
                  className="py-2.5 rounded-xl bg-neutral-900 dark:bg-amber-600 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
                >
                  <HardDriveUpload className="w-4 h-4" />
                  立即全量备份
                </button>
                <button
                  type="button"
                  disabled={backupBusy}
                  onClick={() => void handleListBackups()}
                  className="py-2.5 rounded-xl bg-black/5 dark:bg-white/10 text-xs font-semibold flex items-center justify-center gap-1.5"
                >
                  <DownloadCloud className="w-4 h-4" />
                  查看云端快照
                </button>
              </div>

              {previewSummary && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs space-y-2.5">
                  <div>
                    <div className="font-semibold flex items-center gap-1.5">
                      <span className="px-1.5 py-0.5 rounded bg-amber-600 text-white text-[10px]">
                        {previewSummary.sourceKind === 'desktop' ? '桌面端备份' : '移动端备份'}
                      </span>
                      <span className="truncate">{previewSummary.fileName}</span>
                    </div>
                    <div className="opacity-80 mt-1">
                      书籍 {previewSummary.bookCount} · 字体 {previewSummary.fontCount || 0} · 书签{' '}
                      {previewSummary.bookmarkCount} · 批注 {previewSummary.annotationCount} · 文件源/书源{' '}
                      {previewSummary.sourceCount} · AI/语音 {previewSummary.providerCount} · 凭据密钥{' '}
                      {previewSummary.secretCount} · 净化规则 {previewSummary.cleaningRuleCount}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-amber-500/20">
                    {(
                      [
                        ['books', '书籍/原文件/进度/收藏夹'],
                        ['notes', '书签与批注笔记'],
                        ['sources', '文件源（含 Token/密码）'],
                        ['providers', 'AI/语音（含 API Key）'],
                        ['rules', '净化规则/订阅/发音词典'],
                        ['presets', '排版设置与预设'],
                      ] as const
                    ).map(([key, label]) => (
                      <label key={key} className="flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={restoreSelection[key]}
                          onChange={(e) =>
                            setRestoreSelection((prev) => ({ ...prev, [key]: e.target.checked }))
                          }
                          className="accent-amber-600"
                        />
                        <span className="truncate">{label}</span>
                      </label>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={backupBusy}
                      onClick={() =>
                        void handleRestoreSnapshot(previewSummary.fileName, 'merge', restoreSelection)
                      }
                      className="py-2 rounded-xl bg-amber-600 text-white font-semibold"
                    >
                      合并还原所选项
                    </button>
                    <button
                      type="button"
                      disabled={backupBusy}
                      onClick={() =>
                        void handleRestoreSnapshot(
                          previewSummary.fileName,
                          'overwrite',
                          restoreSelection
                        )
                      }
                      className="py-2 rounded-xl bg-rose-600 text-white font-semibold"
                    >
                      覆盖还原所选项
                    </button>
                  </div>
                </div>
              )}

              {backupList.length > 0 && (
                <div className="space-y-1.5 pt-2">
                  {backupList.map((item) => (
                    <div
                      key={item.fileName}
                      className="flex items-center justify-between gap-1.5 p-2.5 rounded-xl bg-black/5 dark:bg-white/5 text-xs"
                    >
                      <div className="min-w-0 flex-1 flex items-center gap-1.5">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold shrink-0 ${
                            item.sourceKind === 'desktop'
                              ? 'bg-sky-500/15 text-sky-600 dark:text-sky-400'
                              : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {item.sourceKind === 'desktop' ? '桌面' : '移动'}
                        </span>
                        <span className="font-mono truncate">{item.fileName}</span>
                      </div>
                      <button
                        type="button"
                        disabled={backupBusy}
                        onClick={() => void handlePreviewSnapshot(item.fileName)}
                        className="px-2 py-1 rounded-lg bg-amber-600 text-white shrink-0 whitespace-nowrap flex items-center gap-1"
                        title="预览并选择性还原"
                      >
                        <Eye className="w-3 h-3" />
                        选还原
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </main>

      {pickerState && (
        <RemoteTargetPickerModal
          open={true}
          mode={pickerState.mode === 'font' ? 'file' : 'directory'}
          fileExtensions={pickerState.mode === 'font' ? ['.ttf', '.otf', '.woff2'] : []}
          availableSources={
            pickerState.mode === 'font' || pickerState.mode === 'offload'
              ? sources.filter((s) => s.type === 'seafile' || s.type === 'webdav')
              : undefined
          }
          getSourceSecret={getSourceSecret}
          title={
            pickerState.mode === 'font'
              ? '从文件源提取字体（.ttf / .otf / .woff2）'
              : pickerState.mode === 'offload'
                ? '选择缓存云端转移目标目录（Seafile / WebDAV）'
                : pickerState.mode === 'sync'
                  ? '选择增量同步资料库与目录'
                  : '选择全量备份资料库与目录'
          }
          source={pickerState.source}
          secret={pickerState.secret}
          initialRepoId={pickerState.initialRepoId}
          initialDir={pickerState.initialDir}
          onClose={() => setPickerState(null)}
          onSelectFile={async ({ source: src, secret: sec, repoId: rid, entry }) => {
            const adapter = createRemoteAdapter(
              src,
              sec,
              undefined,
              src.type === 'seafile' ? rid || src.repoId : undefined
            );
            const bytes = await adapter.read(entry.path, { limit: 128 * 1024 * 1024 });
            const rec = await addCustomFont(entry.name, bytes);
            showToast(`已从云端提取并导入字体「${rec.name}」`);
            setPickerState(null);
          }}
          onConfirm={async (sel) => {
            if (pickerState.mode === 'offload') {
              const targetSource =
                (sel.sourceId && sources.find((s) => s.id === sel.sourceId)) ||
                pickerState.source;
              const targetSecret =
                targetSource.id === pickerState.source.id
                  ? pickerState.secret
                  : await getSourceSecret(targetSource.id);
              const isFirstTime = !cacheOffloadConfig.sourceId;
              updateCacheOffloadConfig({
                sourceId: targetSource.id,
                sourceName: targetSource.name,
                repoId: sel.repoId || targetSource.repoId || '',
                repoName: sel.repoName || '',
                targetDir: sel.directory,
              });
              setPickerState(null);
              if (isFirstTime) {
                await runCacheOffloadNow({
                  source: targetSource,
                  secret: targetSecret,
                  repoId: sel.repoId || targetSource.repoId,
                  targetDir: sel.directory,
                });
              } else {
                showToast(`已更新缓存转移目标：${targetSource.name} · ${sel.directory}`);
              }
              return;
            }
            if (pickerState.mode === 'sync') {
              updateSyncConfig({
                repoId: sel.repoId,
                repoName: sel.repoName || '',
                syncDir: sel.directory,
              });
              showToast(`已设置同步目标：${sel.repoName ? `${sel.repoName} ` : ''}${sel.directory}`);
            } else {
              void updateBackupConfig({
                repoId: sel.repoId,
                repoName: sel.repoName || '',
                backupDir: sel.directory,
              });
              showToast(`已设置备份目标：${sel.repoName ? `${sel.repoName} ` : ''}${sel.directory}`);
            }
            setPickerState(null);
          }}
        />
      )}

      <ReadingStatsDashboard
        open={showStatsDashboard}
        onClose={() => setShowStatsDashboard(false)}
      />
    </div>
  );
};
