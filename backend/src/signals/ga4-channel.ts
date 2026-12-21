import { SignalSource } from '../generated/prisma/enums.js';

/**
 * Quy "nhóm kênh mặc định" của GA4 về các nguồn app đang dùng (cùng cách hiểu với classify-source.ts).
 * "Unassigned" và "(not set)" là GA4 không biết nguồn: gom với direct, giao diện ghi "Trực tiếp / không rõ".
 */
export function ga4ChannelToSource(channel: string): SignalSource {
  const name = channel.trim().toLowerCase();
  if (/^(paid\b|display$|cross-network$|audio$)/.test(name)) return SignalSource.ads;
  if (name === 'organic social' || name === 'organic video') return SignalSource.social;
  if (name.startsWith('organic')) return SignalSource.organic;
  if (!name || name === 'direct' || name === 'unassigned' || name === '(not set)') return SignalSource.direct;
  // Referral, Email, Affiliates, AI Assistant, SMS... và các kênh Google thêm sau này.
  return SignalSource.referral;
}
