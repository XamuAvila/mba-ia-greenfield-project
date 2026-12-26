import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type Job, UnrecoverableError } from 'bullmq';
import { Repository } from 'typeorm';
import { StorageService } from '../storage/storage.service';
import { Video, VideoStatus } from '../videos/entities/video.entity';
import { VIDEO_QUEUE } from '../videos/videos.constants';
import type { ProcessVideoJob } from '../videos/videos.types';
import {
  MediaService,
  UNREADABLE_VIDEO_MESSAGE,
  UnreadableVideoError,
} from './media.service';

/** The thumbnail frame is taken at this fraction of the duration. */
const THUMBNAIL_POSITION = 0.1;

@Processor(VIDEO_QUEUE, { concurrency: 2 })
export class VideoProcessor extends WorkerHost {
  private readonly logger = new Logger(VideoProcessor.name);

  constructor(
    @InjectRepository(Video) private readonly videos: Repository<Video>,
    private readonly storage: StorageService,
    private readonly media: MediaService,
  ) {
    super();
  }

  async process(job: Job<ProcessVideoJob>): Promise<void> {
    const video = await this.videos.findOneBy({ id: job.data.videoId });
    // A repeated or stale job must not touch a finished or removed video.
    if (video?.status !== VideoStatus.PROCESSING) {
      return;
    }

    const url = await this.storage.presignInternalRead(video.storage_key);
    try {
      const info = await this.media.probe(url);
      const thumbnail = await this.media.thumbnail(
        url,
        info.duration_seconds * THUMBNAIL_POSITION,
      );
      const thumbnailKey = `videos/${video.id}/thumbnail.jpg`;
      await this.storage.putObject(thumbnailKey, thumbnail, 'image/jpeg');
      await this.videos.update(
        { id: video.id, status: VideoStatus.PROCESSING },
        {
          status: VideoStatus.READY,
          duration_seconds: info.duration_seconds,
          metadata: info.metadata,
          thumbnail_key: thumbnailKey,
        },
      );
    } catch (error) {
      if (error instanceof UnreadableVideoError) {
        // biome-ignore lint/style/useErrorCause: BullMQ errors take only a message.
        throw new UnrecoverableError(error.message);
      }
      throw error;
    }
  }

  @OnWorkerEvent('failed')
  async onFailed(job: Job<ProcessVideoJob>, error: Error): Promise<void> {
    this.logger.error(`Video ${job.data.videoId}: ${error.message}`);
    // BullMQ also fails a stalled job (dead worker) as unrecoverable.
    const terminal =
      error.name === 'UnrecoverableError' ||
      job.attemptsMade >= (job.opts.attempts ?? 1);
    if (!terminal) {
      return;
    }
    try {
      await this.videos.update(
        { id: job.data.videoId, status: VideoStatus.PROCESSING },
        {
          status: VideoStatus.ERROR,
          failure_reason:
            error.message === UNREADABLE_VIDEO_MESSAGE
              ? UNREADABLE_VIDEO_MESSAGE
              : 'Processing failed after several attempts',
        },
      );
    } catch (updateError) {
      // An event listener must not reject: it would take the worker down.
      this.logger.error(
        `Video ${job.data.videoId} could not be marked as error`,
        updateError,
      );
    }
  }
}
