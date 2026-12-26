import { ApiProperty } from '@nestjs/swagger';
import { type VideoMetadata, VideoStatus } from '../entities/video.entity';

export class UploadPartUrlDto {
  @ApiProperty({ example: 1 })
  part_number: number;

  @ApiProperty({ description: 'Presigned PUT URL on object storage' })
  url: string;
}

export class UploadedPartDto {
  @ApiProperty({ example: 1 })
  part_number: number;

  @ApiProperty({ example: 67_108_864 })
  size: number;
}

export class UploadPlanDto {
  @ApiProperty({ description: 'Bytes per part; the last one is smaller' })
  part_size: number;

  @ApiProperty({ description: 'Lifetime of the URLs, in seconds' })
  expires_in: number;

  @ApiProperty({ type: [UploadPartUrlDto] })
  parts: UploadPartUrlDto[];
}

export class UploadProgressDto extends UploadPlanDto {
  @ApiProperty({ type: [UploadedPartDto] })
  uploaded_parts: UploadedPartDto[];
}

export class CreatedVideoDto {
  @ApiProperty({ example: 'q3Zr8Kp1_aM' })
  public_id: string;

  @ApiProperty({ enum: VideoStatus })
  status: VideoStatus;

  @ApiProperty({ description: 'Unique address of the video' })
  url: string;

  @ApiProperty({ type: UploadPlanDto })
  upload: UploadPlanDto;
}

export class VideoStateDto {
  @ApiProperty({ example: 'q3Zr8Kp1_aM' })
  public_id: string;

  @ApiProperty({ enum: VideoStatus })
  status: VideoStatus;
}

export class VideoStatusDto extends VideoStateDto {
  @ApiProperty()
  title: string;

  @ApiProperty({ nullable: true, type: String })
  failure_reason: string | null;

  @ApiProperty({ nullable: true, type: Number })
  duration_seconds: number | null;

  @ApiProperty({ nullable: true, type: Object })
  metadata: VideoMetadata | null;

  @ApiProperty()
  created_at: Date;
}

export class VideoChannelDto {
  @ApiProperty()
  nickname: string;

  @ApiProperty()
  name: string;
}

export class PublicVideoDto {
  @ApiProperty({ example: 'q3Zr8Kp1_aM' })
  public_id: string;

  @ApiProperty()
  title: string;

  @ApiProperty()
  duration_seconds: number;

  @ApiProperty({ type: Object })
  metadata: VideoMetadata;

  @ApiProperty()
  created_at: Date;

  @ApiProperty({ type: VideoChannelDto })
  channel: VideoChannelDto;

  @ApiProperty({ description: 'Unique address of the video' })
  url: string;

  @ApiProperty()
  stream_url: string;

  @ApiProperty()
  download_url: string;

  @ApiProperty()
  thumbnail_url: string;
}
