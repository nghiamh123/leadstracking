import { afterEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { UsersService } from './users.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { AccountEmailService } from '../auth/account-email.service.js';

const OWNER = { id: 'owner', email: 'nghia12a319@gmail.com', status: 'active' };
const OTHER_ADMIN = { id: 'admin2', email: 'admin2@x.vn', status: 'active' };
const VICTIM = { id: 'u1', email: 'oanh@x.vn', status: 'active' };
const TARGET = { id: 'u2', email: 'thuy@x.vn', status: 'active' };
const DISABLED = { id: 'u3', email: 'khoa@x.vn', status: 'disabled' };

const MODELS = ['lead', 'order', 'ticket', 'ticketComment', 'ticketImage', 'leadActivity', 'reminder', 'auditLog'] as const;

function setup(leadCount = 0) {
  const users = Object.fromEntries([OWNER, OTHER_ADMIN, VICTIM, TARGET, DISABLED].map((u) => [u.id, u]));
  const model = (count: number) => ({
    count: vi.fn().mockResolvedValue(count),
    updateMany: vi.fn((args) => ({ op: 'updateMany', args })),
  });
  const prisma = {
    user: {
      findUnique: vi.fn(({ where }) => Promise.resolve(users[where.id] ?? null)),
      delete: vi.fn((args) => ({ op: 'delete', args })),
    },
    ...Object.fromEntries(MODELS.map((m) => [m, model(m === 'lead' ? leadCount : 0)])),
    $transaction: vi.fn().mockResolvedValue([]),
  } as Record<string, any>;
  const service = new UsersService(prisma as unknown as PrismaService, {} as AccountEmailService);
  return { service, prisma };
}

afterEach(() => {
  delete process.env.SUPER_ADMIN_EMAIL;
});

describe('UsersService.remove', () => {
  it('admin không phải chủ hệ thống → 403, không xoá gì', async () => {
    const { service, prisma } = setup();
    await expect(service.remove('admin2', 'u1')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.deletePreview('admin2', 'u1')).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('SUPER_ADMIN_EMAIL trong .env thay đổi được tài khoản chủ', async () => {
    process.env.SUPER_ADMIN_EMAIL = 'ADMIN2@x.vn';
    const { service } = setup();
    await expect(service.remove('admin2', 'u1')).resolves.toMatchObject({ ok: true });
    await expect(service.remove('owner', 'u1')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('không tự xoá chính mình', async () => {
    const { service } = setup();
    await expect(service.remove('owner', 'owner')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('tài khoản không tồn tại → 404', async () => {
    const { service } = setup();
    await expect(service.remove('owner', 'nope')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('chưa có dữ liệu → xoá luôn, không cần người nhận', async () => {
    const { service, prisma } = setup(0);
    await expect(service.remove('owner', 'u1')).resolves.toEqual({
      ok: true,
      deletedEmail: 'oanh@x.vn',
      transferred: null,
    });
    const ops = prisma.$transaction.mock.calls[0][0];
    expect(ops).toEqual([{ op: 'delete', args: { where: { id: 'u1' } } }]);
  });

  it('có dữ liệu mà không chọn người nhận → 400', async () => {
    const { service, prisma } = setup(5);
    await expect(service.remove('owner', 'u1')).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it.each([
    ['chính tài khoản bị xoá', 'u1'],
    ['không tồn tại', 'nope'],
    ['đang bị khoá', 'u3'],
  ])('người nhận %s → 400', async (_label, to) => {
    const { service, prisma } = setup(5);
    await expect(service.remove('owner', 'u1', to)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('có dữ liệu → chuyển hết cho người nhận rồi mới xoá, trong 1 transaction', async () => {
    const { service, prisma } = setup(5);
    const res = await service.remove('owner', 'u1', 'u2');
    expect(res.transferred).toMatchObject({ leads: 5 });

    const ops = prisma.$transaction.mock.calls[0][0];
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    // Xoá là bước cuối cùng, sau khi đã chuyển dữ liệu.
    expect(ops.at(-1)).toEqual({ op: 'delete', args: { where: { id: 'u1' } } });

    const moved = ops.slice(0, -1).map((o: { args: { where: object; data: object } }) => [o.args.where, o.args.data]);
    expect(moved).toEqual([
      [{ salesRepId: 'u1' }, { salesRepId: 'u2' }],
      [{ createdById: 'u1' }, { createdById: 'u2' }],
      [{ salesRepId: 'u1' }, { salesRepId: 'u2' }],
      [{ createdById: 'u1' }, { createdById: 'u2' }],
      [{ createdById: 'u1' }, { createdById: 'u2' }],
      [{ assigneeId: 'u1' }, { assigneeId: 'u2' }],
      [{ userId: 'u1' }, { userId: 'u2' }],
      [{ uploadedById: 'u1' }, { uploadedById: 'u2' }],
      [{ userId: 'u1' }, { userId: 'u2' }],
      [{ userId: 'u1' }, { userId: 'u2' }],
      [{ changedById: 'u1' }, { changedById: 'u2' }],
    ]);
    // Mọi bảng có khoá ngoại tới users (trừ bảng cascade/set-null) đều được chuyển.
    for (const m of MODELS) expect(prisma[m].updateMany).toHaveBeenCalled();
  });
});
