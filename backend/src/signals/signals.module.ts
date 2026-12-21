import { Module } from '@nestjs/common';
import { Ga4IngestController } from './ga4-ingest.controller.js';
import { Ga4SyncService } from './ga4-sync.service.js';
import { SignalsController } from './signals.controller.js';
import { SignalsService } from './signals.service.js';

@Module({
  controllers: [SignalsController, Ga4IngestController],
  providers: [SignalsService, Ga4SyncService],
  exports: [SignalsService],
})
export class SignalsModule {}
