const WINDOW_MS = 60_000;
const PRUNE_ABOVE = 5_000;

/**
 * Đếm số lần gọi theo khoá trong từng phút, lưu trong bộ nhớ (mất khi restart, mỗi process đếm riêng) -
 * đủ để chặn gửi dồn dập; không phải hàng rào bảo mật.
 */
export class RateLimiter {
  private hits = new Map<string, { count: number; resetAt: number }>();

  /** true = còn trong hạn mức (và đã tính lần gọi này). */
  allow(key: string, max: number, now = Date.now()): boolean {
    const hit = this.hits.get(key);
    if (!hit || hit.resetAt <= now) {
      if (this.hits.size >= PRUNE_ABOVE) this.prune(now);
      this.hits.set(key, { count: 1, resetAt: now + WINDOW_MS });
      return true;
    }
    hit.count++;
    return hit.count <= max;
  }

  private prune(now: number) {
    for (const [key, hit] of this.hits) if (hit.resetAt <= now) this.hits.delete(key);
  }
}
