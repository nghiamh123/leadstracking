import { Controller, Get, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { Role } from '../generated/prisma/enums.js';
import { SignalsService } from './signals.service.js';

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('signals')
export class SignalsController {
  constructor(private service: SignalsService) {}

  @Roles(Role.admin)
  @Get('status-by-website')
  statusByWebsite() {
    return this.service.statusByWebsite();
  }
}
