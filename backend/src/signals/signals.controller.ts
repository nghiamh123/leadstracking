import { Body, Controller, Get, Header, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { Role } from '../generated/prisma/enums.js';
import { parseSignal } from './parse-signal.js';
import { SignalsService } from './signals.service.js';

@Controller('signals')
export class SignalsController {
  constructor(private service: SignalsService) {}

  /**
   * CÔNG KHAI: script lt.js trên website khách gọi từ trình duyệt của người xem, không có đăng nhập hay
   * key bí mật. Chặn bằng mã website + Origin + hạn mức. Không đọc cookie nên cho phép mọi origin
   * (trình duyệt chỉ cần header này để không báo lỗi đỏ trong console của website khách).
   */
  @Post()
  @HttpCode(204)
  @Header('Access-Control-Allow-Origin', '*')
  ingest(@Req() req: Request, @Body() body: unknown): Promise<void> {
    return this.service.ingest(parseSignal(body), {
      origin: req.header('origin'),
      ip: req.ip,
      userAgent: req.header('user-agent'),
    });
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.admin)
  @Get('status-by-website')
  statusByWebsite() {
    return this.service.statusByWebsite();
  }
}
