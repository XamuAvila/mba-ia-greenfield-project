import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { type Job, UnrecoverableError } from 'bullmq';
import { StorageService } from '../storage/storage.service';
import { Video, VideoStatus } from '../videos/entities/video.entity';
import type { ProcessVideoJob } from '../videos/videos.types';
import { MediaService, UnreadableVideoError } from './media.service';
import { VideoProcessor } from './video.processor';

describe('VideoProcessor', () => {
  let processor: VideoProcessor;
  const videos = { findOneBy: jest.fn(), update: jest.fn() };
  const storage = { presignInternalRead: jest.fn(), putObject: jest.fn() };
  const media = { probe: jest.fn(), thumbnail: jest.fn() };

  const job = (attemptsMade = 1) =>
    ({
      data: { videoId: 'video-id' },
      attemptsMade,
      opts: { attempts: 3 },
    }) as Job<ProcessVideoJob>;

  const video = {
    id: 'video-id',
    status: VideoStatus.PROCESSING,
    storage_key: 'videos/video-id/original',
  };

  beforeEach(async () => {
    jest.resetAllMocks();
    videos.findOneBy.mockResolvedValue(video);
    storage.presignInternalRead.mockResolvedValue('http://storage/signed');
    media.probe.mockResolvedValue({ duration_seconds: 20, metadata: {} });
    media.thumbnail.mockResolvedValue(Buffer.from('jpeg'));

    const module = await Test.createTestingModule({
      providers: [
        VideoProcessor,
        { provide: getRepositoryToken(Video), useValue: videos },
        { provide: StorageService, useValue: storage },
        { provide: MediaService, useValue: media },
      ],
    }).compile();
    processor = module.get(VideoProcessor);
  });

  it('should store the thumbnail and mark the video ready', async () => {
    await processor.process(job());

    expect(media.thumbnail).toHaveBeenCalledWith('http://storage/signed', 2);
    expect(storage.putObject).toHaveBeenCalledWith(
      'videos/video-id/thumbnail.jpg',
      Buffer.from('jpeg'),
      'image/jpeg',
    );
    expect(videos.update).toHaveBeenCalledWith(
      { id: 'video-id', status: VideoStatus.PROCESSING },
      expect.objectContaining({
        status: VideoStatus.READY,
        duration_seconds: 20,
        thumbnail_key: 'videos/video-id/thumbnail.jpg',
      }),
    );
  });

  it.each([
    ['unknown', null],
    ['not processing', { ...video, status: VideoStatus.READY }],
  ])('should do nothing for a video that is %s', async (_label, found) => {
    videos.findOneBy.mockResolvedValue(found);

    await processor.process(job());

    expect(media.probe).not.toHaveBeenCalled();
    expect(videos.update).not.toHaveBeenCalled();
  });

  it('should not retry a file that is not a video', async () => {
    media.probe.mockRejectedValue(new UnreadableVideoError());

    await expect(processor.process(job())).rejects.toThrow(UnrecoverableError);
  });

  it('should keep processing while attempts remain', async () => {
    await processor.onFailed(job(1), new Error('storage unavailable'));

    expect(videos.update).not.toHaveBeenCalled();
  });

  it.each([
    ['the last attempt fails', job(3), new Error('storage unavailable')],
    ['the file is unreadable', job(1), new UnrecoverableError('unreadable')],
  ])(
    'should mark the video as error when %s',
    async (_label, failed, cause) => {
      await processor.onFailed(failed, cause);

      expect(videos.update).toHaveBeenCalledWith(
        { id: 'video-id', status: VideoStatus.PROCESSING },
        { status: VideoStatus.ERROR, failure_reason: expect.any(String) },
      );
    },
  );

  it('should not call a stalled job an unreadable file', async () => {
    await processor.onFailed(
      job(1),
      new UnrecoverableError('job stalled more than allowable limit'),
    );

    expect(videos.update).toHaveBeenCalledWith(
      { id: 'video-id', status: VideoStatus.PROCESSING },
      {
        status: VideoStatus.ERROR,
        failure_reason: 'Processing failed after several attempts',
      },
    );
  });
});
