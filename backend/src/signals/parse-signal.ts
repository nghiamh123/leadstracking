import { BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { IngestSignalDto } from './dto/ingest-signal.dto.js';

/**
 * Script trên website gửi JSON dưới dạng text/plain: trình duyệt coi là "simple request" nên không cần
 * preflight (khách bấm gọi/Zalo là rời trang ngay, preflight dễ làm mất tín hiệu). Vì vậy phải tự
 * parse + validate thay vì dùng ValidationPipe.
 */
export function parseSignal(body: unknown): IngestSignalDto {
  let raw: unknown = body;
  if (typeof body === 'string') {
    try {
      raw = JSON.parse(body);
    } catch {
      throw new BadRequestException('Nội dung không phải JSON');
    }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new BadRequestException('Thiếu dữ liệu tín hiệu');
  }
  const dto = plainToInstance(IngestSignalDto, raw);
  const errors = validateSync(dto, { whitelist: true });
  if (errors.length > 0) {
    throw new BadRequestException(`Trường không hợp lệ: ${errors.map((e) => e.property).join(', ')}`);
  }
  return dto;
}
