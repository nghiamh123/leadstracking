import { IsOptional, IsString, MinLength } from 'class-validator';

export class DeleteUserQueryDto {
  /** Người nhận lại lead, đơn hàng, ticket... của tài khoản bị xoá. Bắt buộc nếu tài khoản đó có dữ liệu. */
  @IsOptional()
  @IsString()
  @MinLength(1)
  transferToId?: string;
}
