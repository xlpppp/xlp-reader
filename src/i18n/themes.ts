import type {
  AppSkinId,
  Locale,
  MarkdownTypographySettings,
  ReaderThemeId,
  TypographyPreset,
  TypographySettings,
} from '../core/types';

export interface AppSkinSpec {
  id: AppSkinId;
  nameZh: string;
  nameEn: string;
  isDark: boolean;
  swatch: string;
  accent: string;
}

export const APP_SKINS: Record<AppSkinId, AppSkinSpec> = {
  ivory: {
    id: 'ivory',
    nameZh: '雅致浅白',
    nameEn: 'Ivory',
    isDark: false,
    swatch: '#f6f5f0',
    accent: '#d97706',
  },
  apricot: {
    id: 'apricot',
    nameZh: '暖杏米白',
    nameEn: 'Apricot',
    isDark: false,
    swatch: '#f7efe1',
    accent: '#c2410c',
  },
  celadon: {
    id: 'celadon',
    nameZh: '青黛浅绿',
    nameEn: 'Celadon',
    isDark: false,
    swatch: '#e9f2eb',
    accent: '#15803d',
  },
  charcoal: {
    id: 'charcoal',
    nameZh: '深邃炭黑',
    nameEn: 'Charcoal',
    isDark: true,
    swatch: '#141518',
    accent: '#f59e0b',
  },
  midnight: {
    id: 'midnight',
    nameZh: '午夜星蓝',
    nameEn: 'Midnight',
    isDark: true,
    swatch: '#0d1526',
    accent: '#38bdf8',
  },
  espresso: {
    id: 'espresso',
    nameZh: '暗夜暖棕',
    nameEn: 'Espresso',
    isDark: true,
    swatch: '#1a1512',
    accent: '#fb923c',
  },
};

export interface ReaderThemeSpec {
  id: ReaderThemeId;
  nameZh: string;
  nameEn: string;
  bg: string;
  surface: string;
  text: string;
  muted: string;
  border: string;
  accent: string;
  isDark: boolean;
}

export const READER_THEMES: Record<ReaderThemeId, ReaderThemeSpec> = {
  paper: {
    id: 'paper',
    nameZh: '雅致纸白',
    nameEn: 'Paper',
    bg: '#faf9f6',
    surface: '#ffffff',
    text: '#1f1d1a',
    muted: '#6e685f',
    border: '#e8e3da',
    accent: '#b45309',
    isDark: false,
  },
  warm: {
    id: 'warm',
    nameZh: '暖杏羊皮',
    nameEn: 'Sepia',
    bg: '#f5ecd7',
    surface: '#fbf4e4',
    text: '#3b2e1e',
    muted: '#7a6852',
    border: '#e5d7bb',
    accent: '#9a3412',
    isDark: false,
  },
  sage: {
    id: 'sage',
    nameZh: '青黛护眼',
    nameEn: 'Sage',
    bg: '#e6efe6',
    surface: '#f1f7f1',
    text: '#1c2b21',
    muted: '#52695a',
    border: '#cfe0d0',
    accent: '#15803d',
    isDark: false,
  },
  slate: {
    id: 'slate',
    nameZh: '深邃炭灰',
    nameEn: 'Slate',
    bg: '#1c1f24',
    surface: '#252930',
    text: '#dcdfe4',
    muted: '#8e96a3',
    border: '#323842',
    accent: '#f59e0b',
    isDark: true,
  },
  midnight: {
    id: 'midnight',
    nameZh: '午夜星蓝',
    nameEn: 'Midnight',
    bg: '#0f172a',
    surface: '#17223b',
    text: '#dbe7f9',
    muted: '#8da2c0',
    border: '#253554',
    accent: '#38bdf8',
    isDark: true,
  },
  oled: {
    id: 'oled',
    nameZh: '极黑护眼',
    nameEn: 'OLED Black',
    bg: '#000000',
    surface: '#111111',
    text: '#c9c9c9',
    muted: '#737373',
    border: '#262626',
    accent: '#fbbf24',
    isDark: true,
  },
};

export const FONT_OPTIONS: Array<{ id: string; label: string; css: string }> = [
  {
    id: 'system-serif',
    label: '优雅宋体 / 衬线',
    css: '"Songti SC", "Noto Serif SC", "Source Serif 4", Georgia, serif',
  },
  {
    id: 'system-sans',
    label: '系统黑体 / 苹方',
    css: '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif',
  },
  {
    id: 'kaiti',
    label: '楷体书韵',
    css: '"Kaiti SC", "STKaiti", "KaiTi", serif',
  },
  {
    id: 'mono',
    label: '等宽代码字体',
    css: '"SF Mono", "JetBrains Mono", ui-monospace, Menlo, monospace',
  },
];

export const DEFAULT_TYPOGRAPHY: TypographySettings = {
  theme: 'paper',
  readingMode: 'paginated',
  fontFamily: 'system-sans',
  fontSize: 18,
  lineHeight: 1.78,
  paragraphSpacing: 14,
  marginHorizontal: 20,
  landscapeMarginLeft: 56,
  landscapeMarginRight: 32,
  textIndent: false,
  tapToTurn: true,
  landscapeDualPage: true,
  pageTransition: 'slide',
  autoTurnIntervalSec: 8,
  autoScrollSpeed: 36,
};

export const DEFAULT_MARKDOWN_TYPOGRAPHY: MarkdownTypographySettings = {
  style: 'github',
  fontSize: 16,
  codeFontSizeOffset: -2,
  lineHeight: 1.68,
  paddingHorizontal: 14,
  codeWrap: false,
};

export const DEFAULT_PRESETS: TypographyPreset[] = [
  {
    id: 'preset-1',
    name: '日间清爽',
    settings: { ...DEFAULT_TYPOGRAPHY, theme: 'paper', fontSize: 18, lineHeight: 1.78 },
  },
  {
    id: 'preset-2',
    name: '纸质暖光',
    settings: { ...DEFAULT_TYPOGRAPHY, theme: 'warm', fontFamily: 'system-serif', fontSize: 19, textIndent: true },
  },
  {
    id: 'preset-3',
    name: '青黛护眼',
    settings: { ...DEFAULT_TYPOGRAPHY, theme: 'sage', fontSize: 18, lineHeight: 1.85 },
  },
  {
    id: 'preset-4',
    name: '夜间炭灰',
    settings: { ...DEFAULT_TYPOGRAPHY, theme: 'slate', fontSize: 18, lineHeight: 1.8 },
  },
  {
    id: 'preset-5',
    name: '深夜极黑',
    settings: { ...DEFAULT_TYPOGRAPHY, theme: 'oled', fontSize: 19, lineHeight: 1.85 },
  },
];

const DICT = {
  'zh-CN': {
    tabLibrary: '书架',
    tabSources: '文件源',
    tabAudio: '听书',
    tabSettings: '设置',
    importBook: '导入书籍',
    continueReading: '继续阅读',
    searchBooks: '搜索书名、作者或标签...',
    emptyLibrary: '书架空空如也',
    emptyLibraryHint: '点击右上角导入本地 Markdown / PDF / EPUB / MOBI / TXT，或在「文件源」连接 Seafile / WebDAV 同步书库',
    allFormats: '全部',
    favorites: '收藏',
    syncNow: '立即同步',
    backupNow: '立即全量备份',
    restoreBackup: '从备份恢复',
    toc: '目录',
    bookmarks: '书签',
    annotations: '批注',
    typography: '排版',
    aiAssistant: 'AI 助手',
    listen: '听书',
  },
  en: {
    tabLibrary: 'Library',
    tabSources: 'Sources',
    tabAudio: 'Audio',
    tabSettings: 'Settings',
    importBook: 'Import',
    continueReading: 'Continue Reading',
    searchBooks: 'Search title, author, tags...',
    emptyLibrary: 'Your library is empty',
    emptyLibraryHint: 'Tap Import to open local Markdown / PDF / EPUB / MOBI / TXT, or connect Seafile / WebDAV in Sources',
    allFormats: 'All',
    favorites: 'Favorites',
    syncNow: 'Sync Now',
    backupNow: 'Full Backup',
    restoreBackup: 'Restore Backup',
    toc: 'Contents',
    bookmarks: 'Bookmarks',
    annotations: 'Notes',
    typography: 'Theme',
    aiAssistant: 'AI',
    listen: 'Listen',
  },
} as const;

export function t(locale: Locale, key: keyof (typeof DICT)['zh-CN']): string {
  return DICT[locale]?.[key] || DICT['zh-CN'][key];
}
