import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service.js';
import { UserStatus } from '../generated/prisma/enums.js';
import type { JwtPayload } from '../common/types/jwt-payload.js';
import { isSuperAdminEmail } from '../common/super-admin.js';

const ME_SELECT = {
  id: true,
  name: true,
  email: true,
  role: true,
  team: true,
  status: true,
  emailVerifiedAt: true,
  notifyTickets: true,
  notifyReminders: true,
  notifyDailyDigest: true,
  mustChangePassword: true,
} as const;

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private jwt: JwtService,
  ) {}

  async login(email: string, password: string) {
    const user = await this.prisma.user.findUnique({ where: { email } });
    // Cùng 1 thông báo lỗi cho email-không-tồn-tại và sai mật khẩu, tránh lộ
    // thông tin email nào có tài khoản trong hệ thống.
    if (!user) throw new UnauthorizedException('Email hoặc mật khẩu không đúng.');
    if (user.status === UserStatus.disabled) {
      throw new UnauthorizedException('Tài khoản đã bị khoá.');
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) throw new UnauthorizedException('Email hoặc mật khẩu không đúng.');

    return user;
  }

  async changeOwnPassword(userId: string, currentPassword: string, newPassword: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const valid = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!valid) throw new UnauthorizedException('Mật khẩu hiện tại không đúng.');
    if (newPassword === currentPassword) {
      throw new BadRequestException('Mật khẩu mới phải khác mật khẩu hiện tại.');
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash, mustChangePassword: false },
    });
    return { ok: true };
  }

  signToken(user: {
    id: string;
    email: string;
    role: JwtPayload['role'];
    team: string | null;
  }): string {
    const payload: JwtPayload = {
      sub: user.id,
      email: user.email,
      role: user.role,
      team: user.team,
    };
    return this.jwt.sign(payload);
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: ME_SELECT });
    // isSuperAdmin: frontend hiện nút Xoá tài khoản (backend vẫn kiểm tra lại khi xoá).
    return user && { ...user, isSuperAdmin: isSuperAdminEmail(user.email) };
  }

  async updateNotificationSettings(
    userId: string,
    data: { notifyTickets?: boolean; notifyReminders?: boolean; notifyDailyDigest?: boolean },
  ) {
    return this.prisma.user.update({
      where: { id: userId },
      data: {
        notifyTickets: data.notifyTickets,
        notifyReminders: data.notifyReminders,
        notifyDailyDigest: data.notifyDailyDigest,
      },
      select: ME_SELECT,
    });
  }
}
