import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service.js';
import { normalizeDomain } from '../common/domain.js';
import { decryptSecret, parseSecretKey } from '../common/secret-box.js';
import { vnDate } from '../common/vn-time.js';
import {
  closeSession,
  CpanelError,
  cpanelOrigin,
  fetchQuota,
  fetchSiteSizes,
  openSession,
  tokenSession,
  type CpanelSession,
} from './cpanel-client.js';

interface Hosting {
  id: string;
  passwordEncrypted: string | null;
  apiTokenEncrypted: string | null;
  website: { domain: string };
}

interface Account {
  origin: string;
  username: string;
  hostings: Hosting[];
}

@Injectable()
export class HostingStorageService {
  private readonly logger = new Logger(HostingStorageService.name);
  private readonly key: Buffer | null;
  private running: Promise<void> | null = null;

  constructor(
    private prisma: PrismaService,
    config: ConfigService,
  ) {
    this.key = parseSecretKey(config.get<string>('HOSTING_SECRET_KEY'));
  }

  @Cron('0 4 * * *', { timeZone: 'Asia/Ho_Chi_Minh' })
  async dailySync() {
    await this.syncAll();
  }

  /**
   * Đo mọi hosting cPanel đã lưu API token hoặc mật khẩu. Bấm nút khi đang đo thì chờ chung lượt đó: đăng nhập dồn dập
   * bằng mật khẩu sai có thể khiến hosting khoá IP máy chủ.
   */
  syncAll(): Promise<void> {
    this.running ??= this.run().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async run() {
    const rows = await this.prisma.hostingAccount.findMany({
      // Trong một tài khoản dùng chung, token/mật khẩu sửa gần nhất là cái đáng tin nhất.
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        loginUrl: true,
        username: true,
        passwordEncrypted: true,
        apiTokenEncrypted: true,
        website: { select: { domain: true } },
      },
    });

    const accounts = new Map<string, Account>();
    for (const { loginUrl, username, ...hosting } of rows) {
      const origin = cpanelOrigin(loginUrl);
      if (!origin || !username) continue;
      const key = `${origin} ${username}`;
      const account = accounts.get(key) ?? { origin, username, hostings: [] };
      account.hostings.push(hosting);
      accounts.set(key, account);
    }
    await Promise.all([...accounts.values()].map((account) => this.syncAccount(account)));
  }

  /** Nhiều website chung một tài khoản hosting chỉ đăng nhập một lần, rồi ghi cho từng website. */
  private async syncAccount({ origin, username, hostings }: Account) {
    const apiToken = hostings.find((h) => h.apiTokenEncrypted)?.apiTokenEncrypted;
    const password = hostings.find((h) => h.passwordEncrypted)?.passwordEncrypted;
    if (!apiToken && !password) return;

    const checkedAt = new Date();
    try {
      const session = apiToken
        ? tokenSession(origin, username, this.decrypt(apiToken))
        : await openSession({ origin, username, password: this.decrypt(password!) });
      const { quota, sizes } = await this.measure(session, origin);
      await this.save(hostings, checkedAt, (h) => ({
        ...quota,
        siteMb: sizes.get(normalizeDomain(h.website.domain)) ?? null,
        error: null,
        checkedAt,
      }));
    } catch (err) {
      const message = err instanceof CpanelError ? err.message : 'Lỗi hệ thống khi đo dung lượng';
      this.logger.error(`Đo dung lượng ${origin} thất bại: ${(err as Error).message}`);
      // Chỉ ghi lỗi, giữ nguyên số đã đo được trước đó trong ngày.
      await this.save(hostings, checkedAt, () => ({ error: message }));
    }
  }

  private async measure(session: CpanelSession, origin: string) {
    try {
      const quota = await fetchQuota(session);
      const sizes = await fetchSiteSizes(session).catch((err: Error) => {
        // Phần phụ: thiếu nó thì vẫn có dung lượng cả tài khoản.
        this.logger.warn(`Không tách được dung lượng từng web ở ${origin}: ${err.message}`);
        return new Map<string, number>();
      });
      return { quota, sizes };
    } finally {
      await closeSession(session);
    }
  }

  private async save<T extends object>(hostings: Hosting[], checkedAt: Date, dataOf: (h: Hosting) => T) {
    const date = new Date(vnDate(checkedAt));
    await this.prisma.$transaction(
      hostings.map((h) => {
        const data = dataOf(h);
        return this.prisma.hostingStorageDaily.upsert({
          where: { hostingId_date: { hostingId: h.id, date } },
          create: { hostingId: h.id, date, checkedAt, ...data },
          update: data,
        });
      }),
    );
  }

  private decrypt(encrypted: string): string {
    if (!this.key) throw new CpanelError('Máy chủ chưa cấu hình HOSTING_SECRET_KEY');
    try {
      return decryptSecret(encrypted, this.key);
    } catch {
      throw new CpanelError('Không giải mã được mật khẩu hoặc API token đã lưu, hãy nhập lại');
    }
  }
}
