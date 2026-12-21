import { IsEnum, IsIn, IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { SignalType } from '../../generated/prisma/enums.js';

/** Tham số quảng cáo mà script nhận ra trên URL trang đầu tiên (chỉ gửi TÊN tham số, không gửi giá trị). */
export const CLICK_IDS = ['gclid', 'gbraid', 'wbraid', 'msclkid', 'ttclid', 'fbclid'] as const;

export class IngestSignalDto {
  /** Website.id - mã công khai, nằm trong thẻ script trên website. */
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  site!: string;

  @IsEnum(SignalType)
  type!: SignalType;

  @IsString()
  @Matches(/^\//)
  @MaxLength(500)
  page!: string;

  @IsString()
  @Matches(/^\//)
  @MaxLength(500)
  landing!: string;

  /** Mã ngẫu nhiên do script tự sinh cho một lượt ghé thăm. */
  @IsString()
  @Matches(/^[a-z0-9-]{8,64}$/i)
  session!: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  referrerHost?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  utmSource?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  utmMedium?: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  utmCampaign?: string;

  @IsOptional()
  @IsIn(CLICK_IDS)
  clickId?: (typeof CLICK_IDS)[number];
}
