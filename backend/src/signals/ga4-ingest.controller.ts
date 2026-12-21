import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiKeyGuard } from '../common/guards/api-key.guard.js';
import { IngestGa4Dto } from './dto/ingest-ga4.dto.js';
import { Ga4SyncService } from './ga4-sync.service.js';

/**
 * Nhận số liệu GA4 do Google Apps Script đẩy lên hằng ngày - xem backend/scripts/ga4-apps-script.
 * Dùng chung key với /gsc/ingest vì cùng một người chạy script, cùng mức tin cậy.
 */
@UseGuards(ApiKeyGuard)
@Controller('ga4/ingest')
export class Ga4IngestController {
  constructor(private service: Ga4SyncService) {}

  @Post()
  @HttpCode(200)
  ingest(@Body() dto: IngestGa4Dto) {
    return this.service.ingest(dto);
  }
}
