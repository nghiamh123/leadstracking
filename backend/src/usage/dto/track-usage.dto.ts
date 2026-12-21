import { IsString, Matches, MaxLength } from 'class-validator';

export class TrackUsageDto {
  /** Đường dẫn trang trong app, VD "/dashboard", "/admin/users" - không nhận query string. */
  @IsString()
  @Matches(/^\/[a-z0-9/-]*$/)
  @MaxLength(60)
  path!: string;
}
