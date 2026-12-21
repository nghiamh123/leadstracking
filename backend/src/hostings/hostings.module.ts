import { Module } from '@nestjs/common';
import { HostingsController } from './hostings.controller.js';
import { HostingsService } from './hostings.service.js';
import { HostingStorageService } from './hosting-storage.service.js';

@Module({
  controllers: [HostingsController],
  providers: [HostingsService, HostingStorageService],
})
export class HostingsModule {}
