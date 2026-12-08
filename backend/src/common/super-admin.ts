/** Tài khoản chủ hệ thống - mặc định là admin seed (prisma/seed.ts). */
const DEFAULT_SUPER_ADMIN_EMAIL = 'nghia12a319@gmail.com';

/**
 * Chỉ tài khoản chủ mới có quyền xoá tài khoản người khác. Đọc env lúc gọi (không phải lúc import)
 * để chắc chắn .env đã được ConfigModule nạp. Đặt SUPER_ADMIN_EMAIL trong .env để đổi.
 */
export function isSuperAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const owner = process.env.SUPER_ADMIN_EMAIL?.trim() || DEFAULT_SUPER_ADMIN_EMAIL;
  return email.trim().toLowerCase() === owner.toLowerCase();
}
