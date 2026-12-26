import { randomUUID } from 'node:crypto';
import { InjectQueue } from '@nestjs/bullmq';
import { Inject, Injectable } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import type { Queue } from 'bullmq';
import { QueryFailedError, Repository } from 'typeorm';
import { ChannelsService } from '../channels/channels.service';
import {
  ChannelNotFoundException,
  UploadIncompleteException,
  UploadNotPendingException,
  VideoNotFoundException,
} from '../common/exceptions/domain.exception';
import appConfig from '../config/app.config';
import { UPLOAD_URL_TTL_SECONDS } from '../storage/storage.constants';
import { StorageService, type UploadedPart } from '../storage/storage.service';
import type { CreateVideoDto } from './dto/create-video.dto';
import type {
  CreatedVideoDto,
  PublicVideoDto,
  UploadPartUrlDto,
  UploadProgressDto,
  VideoStateDto,
  VideoStatusDto,
} from './dto/video-responses.dto';
import {
  Video,
  type VideoMetadata,
  VideoStatus,
} from './entities/video.entity';
import { generatePublicId } from './public-id.util';
import {
  PART_SIZE_BYTES,
  PROCESS_VIDEO_JOB,
  PROCESS_VIDEO_JOB_OPTIONS,
  VIDEO_QUEUE,
} from './videos.constants';
import type { ProcessVideoJob } from './videos.types';

const PG_UNIQUE_VIOLATION = '23505';
const MAX_PUBLIC_ID_ATTEMPTS = 5;

function isPublicIdCollision(error: unknown): boolean {
  if (!(error instanceof QueryFailedError)) {
    return false;
  }
  const { code, detail } = error as QueryFailedError & {
    code?: string;
    detail?: string;
  };
  return code === PG_UNIQUE_VIOLATION && !!detail?.includes('public_id');
}

function partCount(size: number): number {
  return Math.ceil(size / PART_SIZE_BYTES);
}

/** Numbers of the parts that are absent or do not have the expected size. */
function missingParts(size: number, uploaded: UploadedPart[]): number[] {
  const sizes = new Map(uploaded.map((part) => [part.part_number, part.size]));
  const count = partCount(size);
  return Array.from({ length: count }, (_, index) => index + 1).filter(
    (number) => {
      const expected =
        number < count ? PART_SIZE_BYTES : size - (count - 1) * PART_SIZE_BYTES;
      return sizes.get(number) !== expected;
    },
  );
}

@Injectable()
export class VideosService {
  constructor(
    @InjectRepository(Video) private readonly videos: Repository<Video>,
    private readonly storage: StorageService,
    private readonly channels: ChannelsService,
    @InjectQueue(VIDEO_QUEUE) private readonly queue: Queue<ProcessVideoJob>,
    @Inject(appConfig.KEY)
    private readonly app: ConfigType<typeof appConfig>,
  ) {}

  /** Pre-registers the draft and returns where to send the bytes. */
  async create(userId: string, dto: CreateVideoDto): Promise<CreatedVideoDto> {
    const channel = await this.channels.findByUserId(userId);
    if (!channel) {
      throw new ChannelNotFoundException();
    }

    const id = randomUUID();
    const storageKey = `videos/${id}/original`;
    const uploadId = await this.storage.createMultipartUpload(
      storageKey,
      dto.content_type,
    );
    const publicId = await this.insertDraft({
      id,
      channel_id: channel.id,
      title: dto.title ?? dto.filename,
      original_filename: dto.filename,
      content_type: dto.content_type,
      size_bytes: dto.size_bytes,
      status: VideoStatus.DRAFT,
      storage_key: storageKey,
      upload_id: uploadId,
    });

    const numbers = missingParts(dto.size_bytes, []);
    return {
      public_id: publicId,
      status: VideoStatus.DRAFT,
      url: this.videoUrl(publicId),
      upload: {
        part_size: PART_SIZE_BYTES,
        expires_in: UPLOAD_URL_TTL_SECONDS,
        parts: await this.signParts(storageKey, uploadId, numbers),
      },
    };
  }

  /** What storage already has, so an interrupted upload can continue. */
  async getUpload(
    userId: string,
    publicId: string,
  ): Promise<UploadProgressDto> {
    const video = await this.findOwnedDraft(userId, publicId);
    const uploadId = video.upload_id as string;
    const assembled = await this.storage.getObjectSize(video.storage_key);
    if (assembled !== null) {
      // Assembled by a completion that failed later: only complete is left.
      return {
        part_size: PART_SIZE_BYTES,
        expires_in: UPLOAD_URL_TTL_SECONDS,
        uploaded_parts: [],
        parts: [],
      };
    }
    const uploaded = await this.storage.listParts(video.storage_key, uploadId);
    return {
      part_size: PART_SIZE_BYTES,
      expires_in: UPLOAD_URL_TTL_SECONDS,
      uploaded_parts: uploaded.map(({ part_number, size }) => ({
        part_number,
        size,
      })),
      parts: await this.signParts(
        video.storage_key,
        uploadId,
        missingParts(video.size_bytes, uploaded),
      ),
    };
  }

  async completeUpload(
    userId: string,
    publicId: string,
  ): Promise<VideoStateDto> {
    const video = await this.findOwnedDraft(userId, publicId);
    await this.assemble(video);

    // Conditional update: of two concurrent completions only one enqueues.
    const claimed = await this.videos.update(
      { id: video.id, status: VideoStatus.DRAFT },
      { status: VideoStatus.PROCESSING },
    );
    if (!claimed.affected) {
      throw new UploadNotPendingException();
    }
    try {
      await this.queue.add(
        PROCESS_VIDEO_JOB,
        { videoId: video.id },
        { ...PROCESS_VIDEO_JOB_OPTIONS, jobId: video.id },
      );
    } catch (error) {
      await this.videos.update({ id: video.id }, { status: VideoStatus.DRAFT });
      throw error;
    }
    return { public_id: publicId, status: VideoStatus.PROCESSING };
  }

  async getStatus(userId: string, publicId: string): Promise<VideoStatusDto> {
    const video = await this.findOwned(userId, publicId);
    return {
      public_id: video.public_id,
      title: video.title,
      status: video.status,
      failure_reason: video.failure_reason,
      duration_seconds: video.duration_seconds,
      metadata: video.metadata,
      created_at: video.created_at,
    };
  }

  /** Public data of a video, only once it is ready. */
  async getPublished(publicId: string): Promise<PublicVideoDto> {
    const video = await this.findReady(publicId);
    const url = this.videoUrl(publicId);
    return {
      public_id: video.public_id,
      title: video.title,
      duration_seconds: video.duration_seconds as number,
      metadata: video.metadata as VideoMetadata,
      created_at: video.created_at,
      channel: {
        nickname: video.channel.nickname,
        name: video.channel.name,
      },
      url,
      stream_url: `${url}/stream`,
      download_url: `${url}/download`,
      thumbnail_url: `${url}/thumbnail`,
    };
  }

  async getStreamUrl(publicId: string): Promise<string> {
    const video = await this.findReady(publicId);
    return this.storage.presignDownload(video.storage_key);
  }

  async getDownloadUrl(publicId: string): Promise<string> {
    const video = await this.findReady(publicId);
    return this.storage.presignDownload(video.storage_key, {
      filename: video.original_filename,
    });
  }

  async getThumbnailUrl(publicId: string): Promise<string> {
    const video = await this.findReady(publicId);
    return this.storage.presignDownload(video.thumbnail_key as string);
  }

  private async insertDraft(draft: Partial<Video>): Promise<string> {
    for (let attempt = 1; ; attempt += 1) {
      const publicId = generatePublicId();
      try {
        await this.videos.insert({ ...draft, public_id: publicId });
        return publicId;
      } catch (error) {
        if (!isPublicIdCollision(error) || attempt === MAX_PUBLIC_ID_ATTEMPTS) {
          throw error;
        }
      }
    }
  }

  /** Joins the parts into the final object, only if every byte arrived. */
  private async assemble(video: Video): Promise<void> {
    if ((await this.storage.getObjectSize(video.storage_key)) !== null) {
      return;
    }
    const uploadId = video.upload_id as string;
    const uploaded = await this.storage.listParts(video.storage_key, uploadId);
    if (missingParts(video.size_bytes, uploaded).length > 0) {
      throw new UploadIncompleteException();
    }
    const count = partCount(video.size_bytes);
    await this.storage.completeMultipartUpload(
      video.storage_key,
      uploadId,
      uploaded.filter((part) => part.part_number <= count),
    );
  }

  private signParts(
    key: string,
    uploadId: string,
    numbers: number[],
  ): Promise<UploadPartUrlDto[]> {
    return Promise.all(
      numbers.map(async (number) => ({
        part_number: number,
        url: await this.storage.presignUploadPart(key, uploadId, number),
      })),
    );
  }

  private async findOwned(userId: string, publicId: string): Promise<Video> {
    const video = await this.videos.findOne({
      where: { public_id: publicId, channel: { user_id: userId } },
    });
    if (!video) {
      throw new VideoNotFoundException();
    }
    return video;
  }

  private async findOwnedDraft(
    userId: string,
    publicId: string,
  ): Promise<Video> {
    const video = await this.findOwned(userId, publicId);
    if (video.status !== VideoStatus.DRAFT) {
      throw new UploadNotPendingException();
    }
    return video;
  }

  /** Anything not ready is indistinguishable from absent. */
  private async findReady(publicId: string): Promise<Video> {
    const video = await this.videos.findOne({
      where: { public_id: publicId, status: VideoStatus.READY },
      relations: { channel: true },
    });
    if (!video) {
      throw new VideoNotFoundException();
    }
    return video;
  }

  private videoUrl(publicId: string): string {
    return `${this.app.url}/videos/${publicId}`;
  }
}
