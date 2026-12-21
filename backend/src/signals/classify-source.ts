import { SignalSource } from '../generated/prisma/enums.js';
import { normalizeDomain } from '../common/domain.js';

export interface SourceHints {
  siteDomain: string;
  referrerHost?: string;
  utmSource?: string;
  utmMedium?: string;
  clickId?: string;
}

// fbclid không nằm ở đây: Facebook gắn nó vào mọi link, kể cả bài đăng thường.
const PAID_CLICK_IDS = new Set(['gclid', 'gbraid', 'wbraid', 'msclkid', 'ttclid']);
const PAID_MEDIUM = /^(cpc|ppc|cpm|cpv|ads?|display|paid.*)$/;
const SEARCH_HOST =
  /^(google\.[a-z]{2,3}(\.[a-z]{2})?|com\.google\.android\.googlequicksearchbox|bing\.com|coccoc\.com|duckduckgo\.com|([a-z]{2}\.)?search\.yahoo\.com)$/;
const SOCIAL_HOST =
  /(^|\.)(facebook\.com|fb\.com|messenger\.com|m\.me|instagram\.com|threads\.(net|com)|zalo\.me|tiktok\.com|youtube\.com|linkedin\.com|lnkd\.in|pinterest\.com|x\.com|twitter\.com|t\.co)$/;
const SOCIAL_NAME = /^(facebook|fb|instagram|ig|zalo|tiktok|youtube|linkedin|pinterest|threads|twitter|x)$/;

/** Khách tới từ đâu. Thứ tự ưu tiên: dấu hiệu trả phí → UTM người làm marketing tự gắn → referrer. */
export function classifySource(hints: SourceHints): SignalSource {
  const medium = hints.utmMedium?.trim().toLowerCase() ?? '';
  const utmSource = hints.utmSource?.trim().toLowerCase() ?? '';
  if (hints.clickId && PAID_CLICK_IDS.has(hints.clickId)) return SignalSource.ads;
  if (PAID_MEDIUM.test(medium)) return SignalSource.ads;
  if (medium === 'organic') return SignalSource.organic;
  if (medium.startsWith('social') || SOCIAL_NAME.test(utmSource)) return SignalSource.social;

  const site = normalizeDomain(hints.siteDomain);
  const host = normalizeDomain(hints.referrerHost ?? '');
  const isInternal = host === site || host.endsWith(`.${site}`);
  if (host && !isInternal) {
    if (SEARCH_HOST.test(host)) return SignalSource.organic;
    if (SOCIAL_HOST.test(host)) return SignalSource.social;
    return SignalSource.referral;
  }
  if (hints.clickId === 'fbclid') return SignalSource.social;
  return utmSource ? SignalSource.referral : SignalSource.direct;
}
