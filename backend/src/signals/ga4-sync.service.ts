import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { normalizeDomain } from '../common/domain.js';
import { parseIsoDay } from '../gsc/gsc-sync.service.js';
import { SyncScope, SyncStatus } from '../generated/prisma/enums.js';
import type { SignalSource, SignalType } from '../generated/prisma/enums.js';
import { ga4ChannelToSource } from './ga4-channel.js';
import type { Ga4SignalRowDto, IngestGa4Dto } from './dto/ingest-ga4.dto.js';

const MAX_PATH = 500;

interface DailyRow {
  websiteId: string;
  date: Date;
  type: SignalType;
  source: SignalSource;
  landingPath: string;
  count: number;
}

@Injectable()
export class Ga4SyncService {
  constructor(private prisma: PrismaService) {}

  async ingest(dto: IngestGa4Dto) {
    const start = parseIsoDay(dto.rangeStart);
    const end = parseIsoDay(dto.rangeEnd);
    if (!start || !end || start > end) throw new BadRequestException('Khoảng ngày không hợp lệ');

    const domain = normalizeDomain(dto.domain);
    const websites = await this.prisma.website.findMany({ select: { id: true, domain: true } });
    const website = websites.find((w) => normalizeDomain(w.domain) === domain);
    if (!website) throw new NotFoundException(`Không có website nào dùng tên miền "${domain}" trong app`);

    const data = toDailyRows(website.id, dto.rows, start, end);
    try {
      // GA4 còn chỉnh số vài ngày gần nhất, nên mỗi lần gửi thay hẳn cả khoảng thay vì cộng thêm.
      await this.prisma.$transaction([
        this.prisma.ga4SignalDaily.deleteMany({
          where: { websiteId: website.id, date: { gte: start, lte: end } },
        }),
        this.prisma.ga4SignalDaily.createMany({ data }),
      ]);
    } catch (err) {
      await this.writeLog(website.id, SyncStatus.failed, 0, (err as Error).message);
      throw err;
    }
    await this.writeLog(website.id, SyncStatus.success, data.length);
    return { ok: true, websiteId: website.id, rows: data.length };
  }

  private writeLog(websiteId: string, status: SyncStatus, rows: number, message?: string) {
    return this.prisma.syncLog.create({
      data: { websiteId, scope: SyncScope.signals, status, rows, message },
    });
  }
}

/** Gộp các dòng trùng khoá: nhiều kênh GA4 quy về cùng một nguồn, nhiều đường dẫn dài bị cắt giống nhau. */
function toDailyRows(websiteId: string, rows: Ga4SignalRowDto[], start: Date, end: Date): DailyRow[] {
  const byKey = new Map<string, DailyRow>();
  for (const row of rows) {
    const date = parseIsoDay(row.date);
    // Dòng ngoài khoảng sẽ không được xoá ở lần gửi sau, nên từ chối thay vì để số liệu cộng dồn.
    if (!date || date < start || date > end) {
      throw new BadRequestException(`Ngày "${row.date}" nằm ngoài khoảng đã khai báo`);
    }
    const source = ga4ChannelToSource(row.channel);
    const landingPath = toPath(row.landingPage);
    const key = JSON.stringify([row.date, row.type, source, landingPath]);
    const existing = byKey.get(key);
    if (existing) existing.count += row.sessions;
    else byKey.set(key, { websiteId, date, type: row.type, source, landingPath, count: row.sessions });
  }
  return [...byKey.values()];
}

/** "(not set)" hoặc giá trị lạ → chuỗi rỗng: vẫn tính vào tổng, không hiện trong danh sách trang. */
function toPath(landingPage: string): string {
  const path = landingPage.trim().replace(/[?#].*$/, '');
  return path.startsWith('/') ? path.slice(0, MAX_PATH) : '';
}
