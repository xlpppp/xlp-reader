import type {
  BookFormat,
  CleaningRule,
  ContentCleaningConfig,
  TtsPronunciationRule,
} from '../types';

export const BUILTIN_AD_RULES: CleaningRule[] = [
  {
    id: 'builtin-ad-next-page',
    name: '网文翻页/未完提示',
    enabled: true,
    mode: 'regex',
    pattern: '^\\s*(?:本章未完|未完待续|请点击下一页|点击下一页继续阅读|欲知后事如何|小提示：按回车).*$',
    flags: 'gm',
    replacement: '',
    scope: 'global',
    builtin: true,
  },
  {
    id: 'builtin-ad-votes',
    name: '求票/收藏/打赏尾注',
    enabled: true,
    mode: 'regex',
    pattern: '^\\s*[（(【\\[]?\\s*(?:求月票|求推荐票|求订阅|求收藏|求打赏|求追读|感谢.*打赏|投.*月票|请大家收藏)[^\\n]{0,80}$',
    flags: 'gm',
    replacement: '',
    scope: 'global',
    builtin: true,
  },
  {
    id: 'builtin-ad-site-watermark',
    name: '盗版站点网址与访问水印',
    enabled: true,
    mode: 'regex',
    pattern: '^\\s*(?:手机用户请访问|最新章节请访问|记住本站网址|一秒记住|笔趣阁|顶点小说|飘天文学|起点中文网欢迎广大书友|本书首发来自|首发网址|最快更新)[^\\n]{0,120}$',
    flags: 'gm',
    replacement: '',
    scope: 'global',
    builtin: true,
  },
  {
    id: 'builtin-ad-url-line',
    name: '独立广告网址行',
    enabled: false,
    mode: 'regex',
    pattern: '^\\s*(?:https?:\\/\\/|www\\.)[a-z0-9.-]+\\.[a-z]{2,}(?:\\/[^\\s]*)?\\s*$',
    flags: 'gim',
    replacement: '',
    scope: 'global',
    builtin: true,
  },
  {
    id: 'builtin-ad-junk-divider',
    name: '超长乱码分隔符',
    enabled: false,
    mode: 'regex',
    pattern: '^\\s*([=*~#_—-]{8,}|[★☆◆◇■□●○]{5,})\\s*$',
    flags: 'gm',
    replacement: '',
    scope: 'global',
    builtin: true,
  },
];

export const DEFAULT_CLEANING_CONFIG: ContentCleaningConfig = {
  enabled: false,
  collapseBlankLines: true,
  scriptConversion: 'none',
  rules: BUILTIN_AD_RULES.map((r) => ({ ...r })),
};

// Lightweight common Traditional <-> Simplified character pairs for instant offline conversion
const TRAD_CHARS =
  '書閱讀畫體語言學時間開關門問問題實際國際電腦網絡軟體硬體系統資料檔案目錄頁面章節標題註釋筆記設定環境顯示隱藏搜尋尋尋找備份恢復同步載入下載上傳輸檔案夾選擇確認取消刪除編輯新增儲存保存記憶歷史記錄統計數據資訊內容結果過程狀態錯誤警告提示幫助說明版本更新啟動關閉連線服務器地址密碼憑證權限安全隱私鎖定解鎖語音朗讀播放暫停繼續停止速度音量緩存離線線上翻譯解釋總結分析對話助手模型視圖樣式主題背景顏色字體大小行距段距邊距縮進翻頁滾動橫屏豎屏雙頁單頁夜間護眼收藏分類標籤篩選排序導出導入分享複製粘貼高亮劃詞詞典生詞漫畫圖片縮放旋轉寬度高度自動手動預設自定義規則過濾廣告空行合併簡體繁體轉換萬與專為麼義樂書亂爭產親僅從優會傳傷倫偽體餘來俠偵側備傢億儀價優兒黨兩冊寫軍農決況冷準涼減幾憑凱出擊劉則創劃劇劑劍力功務動勞勢勵勸勻匯區醫華協單賣衛卻廠歷厲壓厭參雙發變口古葉號司嘆籲吃合吊同後向嚇嗎君吝吞吟否吧含聽吳吸吹呂呈告員嗚周味呼命和詠咨咬咱咳咸咽哀品哄哇哈響啞嘩員哥哦哨哭哲哺哼唄唇唐喚唬售唯唱唾商問啟啞啡啤啥啦啪啼喀喂善喇喉喊喘喜喝喧喪喬單喵噴喻嗅嗎嗚嗜嗟嗣嗡嗨嗪嘆嘔嘖嘗嘛嘜嘩嘯嘲嘴嘶撫撲敵數文斷無舊時書會來長見貝車門馬魚鳥龍龜';
const SIMP_CHARS =
  '书阅读画体语言学时间开关门问问题实际国际电脑网络软件硬件系统资料档案目录页面章节标题注释笔记设定环境显示隐藏搜寻寻寻找备份恢复同步载入下载上传输档案夹选择确认取消删除编辑新增储存保存记忆历史记录统计数据资讯内容结果过程状态错误警告提示帮助说明版本更新启动关闭连线服务器地址密码凭证权限安全隐私锁定解锁语音朗读播放暂停继续停止速度音量缓存离线线上翻译解释总结分析对话助手模型视图样式主题背景颜色字体大小行距段距边距缩进翻页滚动横屏竖屏双页单页夜间护眼收藏分类标签筛选排序导出导入分享复制粘贴高亮划词词典生词漫画图片缩放旋转宽度高度自动手动预设自定义规则过滤广告空行合并简体繁体转换万与专为么义乐书乱争产亲仅从优会传伤伦伪体余来侠侦侧备家亿仪价优儿党两册写军农决况冷准凉减几凭凯出击刘则创划剧剂剑力功务动劳势励劝匀汇区医华协单卖卫却厂历厉压厌参双发变口古叶号司叹吁吃合吊同后向吓吗君吝吞吟否吧含听吴吸吹吕呈告员呜周味呼命和咏咨咬咱咳咸咽哀品哄哇哈响哑哗员哥哦哨哭哲哺哼呗唇唐唤唬售唯唱唾商问启哑啡啤啥啦啪啼喀喂善喇喉喊喘喜喝喧丧乔单喵喷喻嗅吗呜嗜嗟嗣嗡嗨嗪叹呕啧尝嘛唛哗啸嘲嘴嘶抚扑敌数文断无旧时书会来长见贝车门马鱼鸟龙龟';

let t2sMap: Map<string, string> | null = null;
let s2tMap: Map<string, string> | null = null;

function ensureScriptMaps() {
  if (t2sMap && s2tMap) return;
  t2sMap = new Map();
  s2tMap = new Map();
  const len = Math.min(TRAD_CHARS.length, SIMP_CHARS.length);
  for (let i = 0; i < len; i++) {
    const t = TRAD_CHARS[i];
    const s = SIMP_CHARS[i];
    if (t !== s) {
      if (!t2sMap.has(t)) t2sMap.set(t, s);
      if (!s2tMap.has(s)) s2tMap.set(s, t);
    }
  }
}

export function convertChineseScript(text: string, mode: 'none' | 't2s' | 's2t'): string {
  if (mode === 'none' || !text) return text;
  ensureScriptMaps();
  const map = mode === 't2s' ? t2sMap! : s2tMap!;
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    out += map.get(ch) ?? ch;
  }
  return out;
}

/**
 * Collapse 3 or more consecutive blank lines into exactly 2 blank lines.
 * A "blank line" is a line containing only whitespace (spaces, tabs, NBSP, ideographic space).
 * Example:
 *   "A\n\n\n\nB" (3 blank lines between A and B) -> "A\n\n\nB" (2 blank lines between A and B)
 *   "A\n\n\nB"   (2 blank lines) -> unchanged
 *   "A\n\nB"     (1 blank line)  -> unchanged
 */
export function collapseExcessBlankLinesText(
  input: string,
  opts?: { protectMarkdown?: boolean }
): string {
  const normalized = String(input || '').replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const out: string[] = [];
  let consecutiveBlank = 0;
  let inFence = false;
  let inMath = false;

  for (const line of lines) {
    if (opts?.protectMarkdown) {
      if (/^\s*(`{3,}|~{3,})/.test(line)) {
        inFence = !inFence;
        consecutiveBlank = 0;
        out.push(line);
        continue;
      }
      if (!inFence && /^\s*\$\$\s*$/.test(line)) {
        inMath = !inMath;
        consecutiveBlank = 0;
        out.push(line);
        continue;
      }
      if (inFence || inMath) {
        out.push(line);
        continue;
      }
    }

    const isBlank = /^[ \t\u00a0\u3000]*$/.test(line);
    if (isBlank) {
      consecutiveBlank++;
      if (consecutiveBlank <= 2) {
        out.push('');
      }
    } else {
      consecutiveBlank = 0;
      out.push(line);
    }
  }
  return out.join('\n');
}

/**
 * Collapse 3 or more consecutive empty HTML paragraphs/breaks into 2.
 */
export function collapseExcessBlankLinesHtml(html: string): string {
  if (!html) return html;
  // 1) Collapse 3+ consecutive <br> tags into 2
  let out = html.replace(/(?:<br\s*\/?>\s*){3,}/gi, '<br><br>');
  // 2) Collapse 3+ consecutive empty <p>/<div> blocks into 2
  const emptyBlock = '(?:<(?:p|div)(?:\\s[^>]*)?>\\s*(?:&nbsp;|&#160;|\\u00a0|<br\\s*\\/?>|\\s)*<\\/(?:p|div)>\\s*)';
  const re = new RegExp(`(${emptyBlock}){3,}`, 'gi');
  out = out.replace(re, '<p class="blank-line" aria-hidden="true"></p><p class="blank-line" aria-hidden="true"></p>');
  return out;
}

const MAX_PATTERN_LEN = 500;
const MAX_RULE_COUNT = 1000;

export function compileRuleRegex(rule: CleaningRule): RegExp | null {
  if (!rule.pattern || rule.pattern.length > MAX_PATTERN_LEN) return null;
  try {
    if (rule.mode === 'text') {
      const escaped = rule.pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(escaped, 'g');
    }
    const rawFlags = (rule.flags || 'gm').replace(/[^gimsu]/g, '');
    const flags = rawFlags.includes('g') ? rawFlags : `${rawFlags}g`;
    return new RegExp(rule.pattern, flags);
  } catch {
    return null;
  }
}

export function getActiveCleaningRules(
  config: ContentCleaningConfig,
  opts?: { bookId?: string; bookTitle?: string; format?: BookFormat }
): CleaningRule[] {
  if (!config?.enabled || !Array.isArray(config.rules)) return [];
  const disabledSubs = new Set(
    (config.subscriptions || []).filter((s) => !s.enabled).map((s) => s.id)
  );
  const title = (opts?.bookTitle || '').trim();
  return config.rules.slice(0, MAX_RULE_COUNT).filter((r) => {
    if (!r.enabled || !r.pattern) return false;
    if (r.subscriptionId && disabledSubs.has(r.subscriptionId)) return false;
    if (r.scope === 'book' && opts?.bookId && r.bookId && r.bookId !== opts.bookId) return false;
    if (r.scope === 'book' && !opts?.bookId) return false;
    if (r.bookScope && title) {
      const scopes = r.bookScope.split(/[,，|]/).map((s) => s.trim()).filter(Boolean);
      if (scopes.length > 0 && !scopes.some((s) => title.includes(s))) return false;
    }
    if (r.excludeScope && title) {
      const excludes = r.excludeScope.split(/[,，|]/).map((s) => s.trim()).filter(Boolean);
      if (excludes.some((s) => title.includes(s))) return false;
    }
    if (r.formats && r.formats.length > 0 && opts?.format && !r.formats.includes(opts.format)) {
      return false;
    }
    return true;
  });
}

export function applyCleaningToText(
  text: string,
  config: ContentCleaningConfig | undefined,
  opts?: { bookId?: string; format?: BookFormat; protectMarkdown?: boolean }
): { text: string; hitCount: number; hitsByRule: Record<string, number> } {
  if (!config || !text) {
    return { text: text || '', hitCount: 0, hitsByRule: {} };
  }
  let out = text.replace(/\r\n?/g, '\n');
  let hitCount = 0;
  const hitsByRule: Record<string, number> = {};

  if (config.enabled) {
    const activeRules = getActiveCleaningRules(config, opts);
    for (const rule of activeRules) {
      const re = compileRuleRegex(rule);
      if (!re) continue;
      let count = 0;
      out = out.replace(re, (...args) => {
        count++;
        return rule.replacement ?? '';
      });
      if (count > 0) {
        hitsByRule[rule.id] = count;
        hitCount += count;
      }
    }
  }

  if (config.collapseBlankLines) {
    out = collapseExcessBlankLinesText(out, { protectMarkdown: opts?.protectMarkdown });
  }

  if (config.scriptConversion && config.scriptConversion !== 'none') {
    out = convertChineseScript(out, config.scriptConversion);
  }

  return { text: out, hitCount, hitsByRule };
}

export function applyCleaningToHtml(
  html: string,
  config: ContentCleaningConfig | undefined,
  opts?: { bookId?: string; format?: BookFormat }
): { html: string; hitCount: number } {
  if (!config || !html) return { html: html || '', hitCount: 0 };
  let out = html;
  let hitCount = 0;

  if (typeof DOMParser !== 'undefined' && (config.enabled || config.scriptConversion !== 'none')) {
    const doc = new DOMParser().parseFromString(`<div id="__xlp_clean_root__">${out}</div>`, 'text/html');
    const root = doc.getElementById('__xlp_clean_root__');
    if (root) {
      const activeRules = config.enabled ? getActiveCleaningRules(config, opts) : [];
      const compiled = activeRules
        .map((r) => ({ rule: r, re: compileRuleRegex(r) }))
        .filter((x): x is { rule: CleaningRule; re: RegExp } => x.re !== null);

      const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const textNodes: Text[] = [];
      let node = walker.nextNode();
      while (node) {
        const parentTag = node.parentElement?.tagName?.toLowerCase();
        if (parentTag !== 'code' && parentTag !== 'pre' && parentTag !== 'script' && parentTag !== 'style') {
          textNodes.push(node as Text);
        }
        node = walker.nextNode();
      }

      for (const tn of textNodes) {
        let val = tn.nodeValue || '';
        for (const { rule, re } of compiled) {
          re.lastIndex = 0;
          val = val.replace(re, () => {
            hitCount++;
            return rule.replacement ?? '';
          });
        }
        if (config.scriptConversion && config.scriptConversion !== 'none') {
          val = convertChineseScript(val, config.scriptConversion);
        }
        tn.nodeValue = val;
      }
      out = root.innerHTML;
    }
  } else if (config.enabled || config.scriptConversion !== 'none') {
    // Fallback for non-DOM environments
    const res = applyCleaningToText(out, { ...config, collapseBlankLines: false }, opts);
    out = res.text;
    hitCount = res.hitCount;
  }

  if (config.collapseBlankLines) {
    out = collapseExcessBlankLinesHtml(out);
  }

  return { html: out, hitCount };
}

/**
 * Apply TTS-only pronunciation substitutions (e.g. polyphonic characters, proper nouns)
 * without altering displayed text.
 */
export function applyTtsPronunciationRules(
  text: string,
  rules: TtsPronunciationRule[] | undefined
): string {
  if (!text || !Array.isArray(rules) || rules.length === 0) return text;
  let out = text;
  for (const r of rules) {
    if (!r.enabled || !r.pattern || r.pattern.length > MAX_PATTERN_LEN) continue;
    try {
      const re = r.isRegex
        ? new RegExp(r.pattern, 'g')
        : new RegExp(r.pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
      out = out.replace(re, r.replacement ?? '');
    } catch {
      // skip invalid rule
    }
  }
  return out;
}
