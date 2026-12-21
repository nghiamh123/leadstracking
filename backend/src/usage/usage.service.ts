import { Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service.js';
import { addDays } from '../common/vn-time.js';

const RETENTION_DAYS = 90;
const SUMMARY_DAYS = 30;

export interface UsageSummaryRow {
  userId: string;
  /** Số ngày (giờ VN) có mở app trong 30 ngày qua. */
  activeDays: number;
  dashboardViews: number;
  lastAt: Date;
}

@Injectable()
export class UsageService {
  constructor(private prisma: PrismaService) {}

  async track(userId: string, path: string): Promise<void> {
    await this.prisma.usageEvent.create({ data: { userId, path } });
  }

  summary(now = new Date()): Promise<UsageSummaryRow[]> {
    const since = addDays(now, -SUMMARY_DAYS);
    return this.prisma.$queryRaw<UsageSummaryRow[]>`
      SELECT user_id AS "userId",
             COUNT(DISTINCT (at + INTERVAL '7 hours')::date)::int AS "activeDays",
             COUNT(*) FILTER (WHERE path = '/dashboard')::int AS "dashboardViews",
             MAX(at) AS "lastAt"
      FROM usage_events
      WHERE at >= ${since}
      GROUP BY user_id`;
  }

  /** Dọn lượt mở trang cũ hơn 90 ngày, chạy 03:00 hằng ngày. */
  @Cron('0 3 * * *')
  async purgeOld() {
    await this.prisma.usageEvent.deleteMany({
      where: { at: { lt: addDays(new Date(), -RETENTION_DAYS) } },
    });
  }
}
