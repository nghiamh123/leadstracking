import { describe, expect, it } from 'vitest';
import { classifySource, type SourceHints } from './classify-source.js';

const from = (hints: Partial<SourceHints>) => classifySource({ siteDomain: 'https://www.gomsu.vn/', ...hints });

describe('classifySource', () => {
  it.each([
    ['không có gì', {}, 'direct'],
    ['referrer là chính website', { referrerHost: 'www.gomsu.vn' }, 'direct'],
    ['referrer là subdomain của website', { referrerHost: 'shop.gomsu.vn' }, 'direct'],
    ['Google', { referrerHost: 'www.google.com' }, 'organic'],
    ['Google Việt Nam', { referrerHost: 'www.google.com.vn' }, 'organic'],
    ['Cốc Cốc', { referrerHost: 'coccoc.com' }, 'organic'],
    ['Gmail không phải tìm kiếm', { referrerHost: 'mail.google.com' }, 'referral'],
    ['tên miền giả Google', { referrerHost: 'google.com.evil.vn' }, 'referral'],
    ['Facebook', { referrerHost: 'l.facebook.com' }, 'social'],
    ['Zalo', { referrerHost: 'chat.zalo.me' }, 'social'],
    ['tên miền chỉ kết thúc giống x.com', { referrerHost: 'netflix.com' }, 'referral'],
    ['website khác', { referrerHost: 'bao.vn' }, 'referral'],
    ['Google Ads: gclid thắng referrer Google', { referrerHost: 'www.google.com', clickId: 'gclid' }, 'ads'],
    ['utm_medium=cpc', { utmSource: 'google', utmMedium: 'CPC' }, 'ads'],
    ['quảng cáo Facebook gắn UTM', { utmSource: 'facebook', utmMedium: 'paid_social', clickId: 'fbclid' }, 'ads'],
    ['fbclid đơn thuần là bài đăng thường', { clickId: 'fbclid' }, 'social'],
    ['UTM Zalo', { utmSource: 'zalo', utmMedium: 'message' }, 'social'],
    ['UTM lạ', { utmSource: 'newsletter', utmMedium: 'email' }, 'referral'],
  ] as const)('%s → %s', (_name, hints, expected) => {
    expect(from(hints)).toBe(expected);
  });
});
