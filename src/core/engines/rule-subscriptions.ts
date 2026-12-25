import { createId, httpsUrl } from '../crypto';
import { nativeFetch, type FetcherFn } from '../platform/bridge';
import type { CleaningRule, RuleSubscription } from '../types';
import { compileRuleRegex } from './content-cleaner';

const MAX_SUBSCRIPTION_BYTES = 4 * 1024 * 1024;
const MAX_RULES_PER_SUBSCRIPTION = 500;

export interface ParsedRuleBundle {
  detectedFormat: 'legado' | 'qianyue' | 'xlp' | 'generic';
  rules: CleaningRule[];
  skipped: number;
}

function asBool(val: unknown, fallback: boolean): boolean {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val !== 0;
  if (typeof val === 'string') {
    const low = val.trim().toLowerCase();
    if (low === 'true' || low === '1' || low === 'yes') return true;
    if (low === 'false' || low === '0' || low === 'no') return false;
  }
  return fallback;
}

function extractRawArray(parsed: unknown): {
  items: Array<Record<string, unknown>>;
  detectedFormat: ParsedRuleBundle['detectedFormat'];
} {
  if (Array.isArray(parsed)) {
    const sample = parsed[0] as Record<string, unknown> | undefined;
    let detectedFormat: ParsedRuleBundle['detectedFormat'] = 'generic';
    if (sample && typeof sample === 'object') {
      if ('isRegex' in sample || 'scopeContent' in sample || 'timeoutMillisecond' in sample) {
        detectedFormat = 'legado';
      } else if ('ruleName' in sample || 'find' in sample || 'replaceTo' in sample || 'useRegex' in sample) {
        detectedFormat = 'qianyue';
      } else if ('mode' in sample && 'scope' in sample) {
        detectedFormat = 'xlp';
      }
    }
    return {
      items: parsed.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object')),
      detectedFormat,
    };
  }
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    const arr =
      (Array.isArray(obj.rules) && obj.rules) ||
      (Array.isArray(obj.replaceRules) && obj.replaceRules) ||
      (Array.isArray(obj.txtReplaceRule) && obj.txtReplaceRule) ||
      (Array.isArray(obj.data) && obj.data) ||
      (Array.isArray(obj.list) && obj.list) ||
      null;
    if (arr) {
      const sub = extractRawArray(arr);
      const detectedFormat =
        'schema' in obj && Array.isArray(obj.rules)
          ? 'xlp'
          : 'replaceRules' in obj || 'txtReplaceRule' in obj
            ? 'legado'
            : sub.detectedFormat === 'generic'
              ? 'qianyue'
              : sub.detectedFormat;
      return { items: sub.items, detectedFormat };
    }
  }
  throw new Error('无法识别的规则库 JSON 结构（需要规则数组或含 rules/replaceRules/data 字段的对象）');
}

/**
 * Parse external replacement/purification rule libraries:
 * - Legado / 阅读 / 开源阅读 (replaceRule / txtReplaceRule JSON)
 * - 千阅 / 异次元 / 通用阅读器 JSON (array or { rules / data / list })
 * - Xlp Reader native CleaningRule JSON
 */
export function parseExternalCleaningRules(
  rawText: string,
  opts?: { subscriptionId?: string; defaultGroup?: string }
): ParsedRuleBundle {
  const trimmed = String(rawText || '').trim().replace(/^\uFEFF/, '');
  if (!trimmed) throw new Error('规则内容为空');
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error('规则库不是有效的 JSON 格式');
  }

  const { items, detectedFormat } = extractRawArray(parsed);
  const rules: CleaningRule[] = [];
  let skipped = 0;

  for (const raw of items) {
    if (rules.length >= MAX_RULES_PER_SUBSCRIPTION) {
      skipped++;
      continue;
    }

    // Legado/Qianyue sometimes have title-only rules (scopeContent === false)
    if (raw.scopeContent === false && raw.scopeTitle === true) {
      skipped++;
      continue;
    }

    const pattern = String(
      raw.pattern ?? raw.regex ?? raw.search ?? raw.find ?? raw.rule ?? raw.keyword ?? raw.match ?? ''
    );
    if (!pattern || pattern.length > 500) {
      skipped++;
      continue;
    }

    const replacement = String(
      raw.replacement ?? raw.replace ?? raw.replaceTo ?? raw.replaceWith ?? raw.to ?? ''
    );

    const name = String(
      raw.name ?? raw.title ?? raw.ruleName ?? raw.desc ?? pattern.slice(0, 24)
    ).trim() || '未命名规则';

    let mode: 'text' | 'regex' = 'regex';
    if (raw.mode === 'text' || raw.mode === 'regex') {
      mode = raw.mode;
    } else if ('isRegex' in raw) {
      mode = asBool(raw.isRegex, true) ? 'regex' : 'text';
    } else if ('useRegex' in raw) {
      mode = asBool(raw.useRegex, true) ? 'regex' : 'text';
    } else if (typeof raw.regex === 'boolean') {
      mode = raw.regex ? 'regex' : 'text';
    }

    const enabled = asBool(
      raw.isEnabled ?? raw.enabled ?? raw.enable ?? raw.active,
      true
    );

    const group = String(raw.group ?? raw.category ?? raw.tag ?? opts?.defaultGroup ?? '').trim() || undefined;
    const bookScope = typeof raw.scope === 'string' && raw.scope !== 'global' && raw.scope !== 'book'
      ? raw.scope.trim()
      : typeof raw.bookName === 'string'
        ? raw.bookName.trim()
        : undefined;
    const excludeScope = typeof raw.excludeScope === 'string' ? raw.excludeScope.trim() || undefined : undefined;

    const candidate: CleaningRule = {
      id: opts?.subscriptionId
        ? `sub_${opts.subscriptionId}_${rules.length}`
        : createId('rule'),
      name,
      enabled,
      mode,
      pattern,
      flags: typeof raw.flags === 'string' && raw.flags.trim() ? raw.flags.trim() : 'gm',
      replacement,
      scope: 'global',
      ...(bookScope ? { bookScope } : {}),
      ...(excludeScope ? { excludeScope } : {}),
      ...(group ? { group } : {}),
      ...(opts?.subscriptionId ? { subscriptionId: opts.subscriptionId } : {}),
    };

    // Validate regex compiles safely before accepting
    if (!compileRuleRegex(candidate)) {
      skipped++;
      continue;
    }

    rules.push(candidate);
  }

  return { detectedFormat, rules, skipped };
}

/**
 * Fetch and parse a remote rule subscription URL (Legado / 千阅 / Reader / Xlp JSON).
 */
export async function fetchRuleSubscription(
  sub: Pick<RuleSubscription, 'id' | 'name' | 'url'>,
  opts?: { fetcher?: FetcherFn; signal?: AbortSignal }
): Promise<ParsedRuleBundle> {
  const u = httpsUrl(sub.url, { allowLocalHttp: true });
  const fetcher = opts?.fetcher || nativeFetch;
  const res = await fetcher(u.href, {
    headers: { Accept: 'application/json, text/plain, */*' },
    signal: opts?.signal,
  });
  if (!res.ok) {
    throw new Error(`拉取规则订阅失败 (HTTP ${res.status})`);
  }
  const text = await res.text();
  if (text.length > MAX_SUBSCRIPTION_BYTES) {
    throw new Error('规则库文件超过 4 MiB 上限');
  }
  return parseExternalCleaningRules(text, {
    subscriptionId: sub.id,
    defaultGroup: sub.name,
  });
}
