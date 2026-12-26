import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { MAX_VIDEO_SIZE_BYTES } from '../videos.constants';

const VIDEO_MIME_TYPE = /^video\/[\w.+-]+$/;

export class CreateVideoDto {
  /**
   * Name of the file being uploaded.
   * @example "holiday.mp4"
   */
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  filename: string;

  /**
   * MIME type of the file.
   * @example "video/mp4"
   */
  @Matches(VIDEO_MIME_TYPE, { message: 'content_type must be video/*' })
  @MaxLength(100)
  content_type: string;

  /** Exact size of the file in bytes, up to 10 GiB. */
  @IsInt()
  @Min(1)
  @Max(MAX_VIDEO_SIZE_BYTES)
  size_bytes: number;

  /** Defaults to the file name. */
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  title?: string;
}
