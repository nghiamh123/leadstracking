-- AlterTable
ALTER TABLE "users" ADD COLUMN     "must_change_password" BOOLEAN NOT NULL DEFAULT false;

-- Tài khoản không phải admin hiện có đều đang dùng mật khẩu admin cấp (chưa có cách tự đổi)
-- → bắt đổi ở lần đăng nhập tới.
UPDATE "users" SET "must_change_password" = true WHERE "role" <> 'admin';
