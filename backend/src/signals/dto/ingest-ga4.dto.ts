import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsString,
  Matches,
  Min,
  ValidateNested,
} from 'class-validator';
import { SignalType } from '../../generated/prisma/enums.js';

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

export class Ga4SignalRowDto {
  @Matches(ISO_DAY)
  date!: string;

  @IsEnum(SignalType)
  type!: SignalType;

  /** sessionDefaultChannelGroup của GA4, VD "Organic Search". */
  @IsString()
  channel!: string;

  /** landingPage của GA4: đường dẫn không kèm query string, hoặc "(not set)". */
  @IsString()
  landingPage!: string;

  @IsInt()
  @Min(1)
  sessions!: number;
}

export class IngestGa4Dto {
  @IsString()
  @IsNotEmpty()
  domain!: string;

  /** Khoảng ngày script đã hỏi GA4 (tính cả hai đầu): số cũ trong khoảng này được thay bằng `rows`. */
  @Matches(ISO_DAY)
  rangeStart!: string;

  @Matches(ISO_DAY)
  rangeEnd!: string;

  /** Có thể rỗng: website không có lượt liên hệ nào trong khoảng này. */
  @IsArray()
  @ArrayMaxSize(20_000)
  @ValidateNested({ each: true })
  @Type(() => Ga4SignalRowDto)
  rows!: Ga4SignalRowDto[];
}
