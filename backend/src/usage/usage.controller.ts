import { Body, Controller, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import type { JwtPayload } from '../common/types/jwt-payload.js';
import { Role } from '../generated/prisma/enums.js';
import { TrackUsageDto } from './dto/track-usage.dto.js';
import { UsageService } from './usage.service.js';

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('usage')
export class UsageController {
  constructor(private service: UsageService) {}

  /** Frontend gọi mỗi khi người dùng chuyển trang. */
  @Post()
  @HttpCode(204)
  track(@CurrentUser() user: JwtPayload, @Body() dto: TrackUsageDto): Promise<void> {
    return this.service.track(user.sub, dto.path);
  }

  @Roles(Role.admin)
  @Get('summary')
  summary() {
    return this.service.summary();
  }
}
