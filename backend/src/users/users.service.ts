import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service.js';
import { UserStatus, type Role } from '../generated/prisma/enums.js';
import type { InviteUserDto } from './dto/invite-user.dto.js';
import { AccountEmailService } from '../auth/account-email.service.js';
import { isSuperAdminEmail } from '../common/super-admin.js';

// Không bao giờ trả passwordHash ra ngoài API, kể cả cho admin.
const PUBLIC_USER_SELECT = {
  id: true,
  name: true,
  email: true,
  role: true,
  team: true,
  status: true,
  emailVerifiedAt: true,
  mustChangePassword: true,
  createdAt: true,
} as const;

@Injectable()
export class UsersService {
  constructor(
    private prisma: PrismaService,
    private accountEmail: AccountEmailService,
  ) {}

  findAll() {
    return this.prisma.user.findMany({
      orderBy: { createdAt: 'asc' },
      select: PUBLIC_USER_SELECT,
    });
  }

  async invite(dto: InviteUserDto) {
    const existing = await this.prisma.user.findUnique({ where: { email: dto.email } });
    if (existing) {
      throw new ConflictException('Email này đã có tài khoản trong hệ thống');
    }
    const passwordHash = await bcrypt.hash(dto.password, 10);
    const user = await this.prisma.user.create({
      data: {
        name: dto.name,
        email: dto.email,
        role: dto.role,
        team: dto.team,
        passwordHash,
        // Mật khẩu do admin cấp → bắt người dùng tự đổi ở lần đăng nhập đầu.
        mustChangePassword: true,
        status: UserStatus.active,
      },
      select: PUBLIC_USER_SELECT,
    });
    // Gửi luôn link xác minh để người mới nhận được email thông báo; lỗi gửi không chặn việc tạo tài khoản.
    await this.accountEmail.sendVerification(user.id).catch(() => undefined);
    return user;
  }

  /** Admin gửi lại link xác minh cho người dùng (VD người đó báo không thấy email). */
  async sendVerification(id: string) {
    await this.assertExists(id);
    return this.accountEmail.sendVerification(id);
  }

  async updateRole(id: string, role: Role) {
    await this.assertExists(id);
    return this.prisma.user.update({ where: { id }, data: { role }, select: PUBLIC_USER_SELECT });
  }

  async updateStatus(id: string, status: UserStatus) {
    await this.assertExists(id);
    return this.prisma.user.update({
      where: { id },
      data: { status },
      select: PUBLIC_USER_SELECT,
    });
  }

  /** Admin đặt lại mật khẩu cho người khác (khi họ quên, không cần mật khẩu cũ). */
  async resetPassword(id: string, newPassword: string) {
    await this.assertExists(id);
    const passwordHash = await bcrypt.hash(newPassword, 10);
    await this.prisma.user.update({
      where: { id },
      data: { passwordHash, mustChangePassword: true },
    });
    return { ok: true };
  }

  /** Số bản ghi sẽ được chuyển cho người nhận khi xoá tài khoản này (hiện trong hộp thoại xác nhận). */
  async deletePreview(actorId: string, id: string) {
    await this.assertCanDelete(actorId, id);
    return this.countOwnedData(id);
  }

  /**
   * Xoá vĩnh viễn tài khoản - chỉ tài khoản chủ (SUPER_ADMIN_EMAIL) được làm.
   * Dữ liệu nghiệp vụ (lead, đơn hàng, ticket, lịch sử...) được chuyển cho `transferToId` trong cùng
   * transaction rồi mới xoá, nên không mất số liệu. Lịch sử chat Trợ lý AI và token email xoá theo
   * (onDelete: Cascade); lịch sử đăng nhập giữ lại, chỉ bỏ liên kết (onDelete: SetNull).
   */
  async remove(actorId: string, id: string, transferToId?: string) {
    const user = await this.assertCanDelete(actorId, id);
    const counts = await this.countOwnedData(id);
    const hasData = Object.values(counts).some((n) => n > 0);

    if (hasData && !transferToId) {
      throw new BadRequestException('Tài khoản này có dữ liệu - hãy chọn người nhận lại dữ liệu trước khi xoá.');
    }
    if (transferToId) {
      if (transferToId === id) throw new BadRequestException('Người nhận phải là tài khoản khác.');
      const target = await this.prisma.user.findUnique({ where: { id: transferToId } });
      if (!target) throw new BadRequestException('Không tìm thấy người nhận dữ liệu.');
      if (target.status === UserStatus.disabled) {
        throw new BadRequestException('Người nhận đang bị khoá - hãy chọn tài khoản đang hoạt động.');
      }
    }

    const to = transferToId!;
    await this.prisma.$transaction([
      ...(hasData
        ? [
            this.prisma.lead.updateMany({ where: { salesRepId: id }, data: { salesRepId: to } }),
            this.prisma.lead.updateMany({ where: { createdById: id }, data: { createdById: to } }),
            this.prisma.order.updateMany({ where: { salesRepId: id }, data: { salesRepId: to } }),
            this.prisma.order.updateMany({ where: { createdById: id }, data: { createdById: to } }),
            this.prisma.ticket.updateMany({ where: { createdById: id }, data: { createdById: to } }),
            this.prisma.ticket.updateMany({ where: { assigneeId: id }, data: { assigneeId: to } }),
            this.prisma.ticketComment.updateMany({ where: { userId: id }, data: { userId: to } }),
            this.prisma.ticketImage.updateMany({ where: { uploadedById: id }, data: { uploadedById: to } }),
            this.prisma.leadActivity.updateMany({ where: { userId: id }, data: { userId: to } }),
            this.prisma.reminder.updateMany({ where: { userId: id }, data: { userId: to } }),
            this.prisma.auditLog.updateMany({ where: { changedById: id }, data: { changedById: to } }),
          ]
        : []),
      this.prisma.user.delete({ where: { id } }),
    ]);
    return { ok: true, deletedEmail: user.email, transferred: hasData ? counts : null };
  }

  private async assertCanDelete(actorId: string, id: string) {
    const actor = await this.prisma.user.findUnique({ where: { id: actorId } });
    if (!actor || !isSuperAdminEmail(actor.email)) {
      throw new ForbiddenException('Chỉ tài khoản chủ hệ thống mới được xoá tài khoản.');
    }
    if (actorId === id) throw new BadRequestException('Không thể tự xoá tài khoản của chính mình.');
    return this.assertExists(id);
  }

  private async countOwnedData(id: string) {
    const [leads, orders, tickets, ticketComments, ticketImages, leadActivities, reminders, auditLogs] =
      await Promise.all([
        this.prisma.lead.count({ where: { OR: [{ salesRepId: id }, { createdById: id }] } }),
        this.prisma.order.count({ where: { OR: [{ salesRepId: id }, { createdById: id }] } }),
        this.prisma.ticket.count({ where: { OR: [{ createdById: id }, { assigneeId: id }] } }),
        this.prisma.ticketComment.count({ where: { userId: id } }),
        this.prisma.ticketImage.count({ where: { uploadedById: id } }),
        this.prisma.leadActivity.count({ where: { userId: id } }),
        this.prisma.reminder.count({ where: { userId: id } }),
        this.prisma.auditLog.count({ where: { changedById: id } }),
      ]);
    return { leads, orders, tickets, ticketComments, ticketImages, leadActivities, reminders, auditLogs };
  }

  private async assertExists(id: string) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('Không tìm thấy người dùng');
    return user;
  }
}
