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
  bgPattern?: string;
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
    bgPattern: 'radial-gradient(circle at 20% 20%, rgba(180,120,40,0.06), transparent 60%), radial-gradient(circle at 80% 80%, rgba(160,100,30,0.05), transparent 55%)',
    surface: '#fbf4e4',
    text: '#3b2e1e',
    muted: '#7a6852',
    border: '#e5d7bb',
    accent: '#9a3412',
    isDark: false,
  },
  xuan: {
    id: 'xuan',
    nameZh: '古韵宣纸',
    nameEn: 'Xuan Paper',
    bg: '#f3ebd8',
    bgPattern: 'repeating-linear-gradient(0deg, rgba(139,109,68,0.025) 0px, rgba(139,109,68,0.025) 1px, transparent 1px, transparent 28px)',
    surface: '#faf4e6',
    text: '#2d2419',
    muted: '#6f604b',
    border: '#dfd3ba',
    accent: '#8c3b20',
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
  linen: {
    id: 'linen',
    nameZh: '素雅亚麻',
    nameEn: 'Linen',
    bg: '#eeece7',
    bgPattern: 'repeating-linear-gradient(45deg, rgba(0,0,0,0.015) 0px, rgba(0,0,0,0.015) 2px, transparent 2px, transparent 8px)',
    surface: '#f6f5f1',
    text: '#262523',
    muted: '#6b6863',
    border: '#dcd9d0',
    accent: '#4b5563',
    isDark: false,
  },
  sky: {
    id: 'sky',
    nameZh: '晴空淡蓝',
    nameEn: 'Sky Mist',
    bg: '#eaf2f8',
    surface: '#f4f9fc',
    text: '#1b2a38',
    muted: '#546b80',
    border: '#cfe0ee',
    accent: '#0369a1',
    isDark: false,
  },
  sakura: {
    id: 'sakura',
    nameZh: '樱粉轻语',
    nameEn: 'Sakura',
    bg: '#f9eff1',
    surface: '#fdf7f8',
    text: '#382228',
    muted: '#7c5b64',
    border: '#edd8dd',
    accent: '#be185d',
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
  forest: {
    id: 'forest',
    nameZh: '墨玉深绿',
    nameEn: 'Deep Forest',
    bg: '#111c17',
    surface: '#182720',
    text: '#cfe0d6',
    muted: '#7e998a',
    border: '#24382f',
    accent: '#34d399',
    isDark: true,
  },
  sepiaDark: {
    id: 'sepiaDark',
    nameZh: '暗夜羊皮',
    nameEn: 'Dark Sepia',
    bg: '#1c1712',
    surface: '#272019',
    text: '#d9cbb8',
    muted: '#94836e',
    border: '#382e24',
    accent: '#f59e0b',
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
  marginTop: 14,
  marginBottom: 14,
  landscapeMarginLeft: 56,
  landscapeMarginRight: 32,
  textIndent: false,
  tapToTurn: true,
  landscapeDualPage: true,
  pageTransition: 'slide',
  autoTurnIntervalSec: 8,
  autoScrollSpeed: 36,
  backgroundImageOpacity: 0.35,
  lastLightTheme: 'paper',
  lastDarkTheme: 'oled',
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
