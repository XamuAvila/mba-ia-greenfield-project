import { getQueueToken } from '@nestjs/bullmq';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { QueryFailedError } from 'typeorm';
import { ChannelsService } from '../channels/channels.service';
import {
  ChannelNotFoundException,
  UploadIncompleteException,
  UploadNotPendingException,
  VideoNotFoundException,
} from '../common/exceptions/domain.exception';
import appConfig from '../config/app.config';
import { StorageService } from '../storage/storage.service';
import { Video, VideoStatus } from './entities/video.entity';
import { PART_SIZE_BYTES, VIDEO_QUEUE } from './videos.constants';
import { VideosService } from './videos.service';

const SIZE = PART_SIZE_BYTES + 10;

describe('VideosService', () => {
  let service: VideosService;
  const videos = {
    insert: jest.fn(),
    findOne: jest.fn(),
    update: jest.fn(),
  };
  const storage = {
    createMultipartUpload: jest.fn(),
    presignUploadPart: jest.fn(),
    listParts: jest.fn(),
    completeMultipartUpload: jest.fn(),
    getObjectSize: jest.fn(),
  };
  const channels = { findByUserId: jest.fn() };
  const queue = { add: jest.fn() };

  const dto = {
    filename: 'holiday.mp4',
    content_type: 'video/mp4',
    size_bytes: SIZE,
  };

  const draft = (overrides: Partial<Video> = {}) =>
    ({
      id: 'video-id',
      public_id: 'abcdefghijk',
      status: VideoStatus.DRAFT,
      size_bytes: SIZE,
      storage_key: 'videos/video-id/original',
      upload_id: 'upload-1',
      ...overrides,
    }) as Video;

  const fullParts = [
    { part_number: 1, size: PART_SIZE_BYTES, etag: 'a' },
    { part_number: 2, size: 10, etag: 'b' },
  ];

  beforeEach(async () => {
    jest.resetAllMocks();
    channels.findByUserId.mockResolvedValue({ id: 'channel-id' });
    storage.createMultipartUpload.mockResolvedValue('upload-1');
    storage.presignUploadPart.mockImplementation(
      (_key: string, _upload: string, part: number) =>
        Promise.resolve(`http://storage/part-${part}`),
    );
    videos.update.mockResolvedValue({ affected: 1 });

    const module = await Test.createTestingModule({
      providers: [
        VideosService,
        { provide: getRepositoryToken(Video), useValue: videos },
        { provide: StorageService, useValue: storage },
        { provide: ChannelsService, useValue: channels },
        { provide: getQueueToken(VIDEO_QUEUE), useValue: queue },
        { provide: appConfig.KEY, useValue: { url: 'http://api.test' } },
      ],
    }).compile();
    service = module.get(VideosService);
  });

  describe('create', () => {
    it('should pre-register a draft and sign one URL per part', async () => {
      const result = await service.create('user-id', dto);

      expect(videos.insert).toHaveBeenCalledWith(
        expect.objectContaining({
          channel_id: 'channel-id',
          title: 'holiday.mp4',
          status: VideoStatus.DRAFT,
          upload_id: 'upload-1',
        }),
      );
      expect(result.upload.parts).toEqual([
        { part_number: 1, url: 'http://storage/part-1' },
        { part_number: 2, url: 'http://storage/part-2' },
      ]);
      expect(result.url).toBe(`http://api.test/videos/${result.public_id}`);
    });

    it('should draw another public_id when it collides', async () => {
      const collision = Object.assign(
        new QueryFailedError('insert', [], new Error('duplicate')),
        { code: '23505', detail: 'Key (public_id)=(x) already exists.' },
      );
      videos.insert.mockRejectedValueOnce(collision).mockResolvedValue({});

      await service.create('user-id', dto);

      const [first, second] = videos.insert.mock.calls;
      expect(second[0].public_id).not.toBe(first[0].public_id);
    });

    it('should refuse a user without a channel', async () => {
      channels.findByUserId.mockResolvedValue(null);

      await expect(service.create('user-id', dto)).rejects.toThrow(
        ChannelNotFoundException,
      );
      expect(storage.createMultipartUpload).not.toHaveBeenCalled();
    });
  });

  describe('getUpload', () => {
    it('should sign only the missing parts', async () => {
      videos.findOne.mockResolvedValue(draft());
      storage.getObjectSize.mockResolvedValue(null);
      storage.listParts.mockResolvedValue([fullParts[0]]);

      const result = await service.getUpload('user-id', 'abcdefghijk');

      expect(result.uploaded_parts).toEqual([
        { part_number: 1, size: PART_SIZE_BYTES },
      ]);
      expect(result.parts).toEqual([
        { part_number: 2, url: 'http://storage/part-2' },
      ]);
    });
  });

  describe('completeUpload', () => {
    beforeEach(() => {
      videos.findOne.mockResolvedValue(draft());
      storage.getObjectSize.mockResolvedValue(null);
      storage.listParts.mockResolvedValue(fullParts);
    });

    it('should assemble the object, move to processing and enqueue one job', async () => {
      const result = await service.completeUpload('user-id', 'abcdefghijk');

      expect(storage.completeMultipartUpload).toHaveBeenCalledWith(
        'videos/video-id/original',
        'upload-1',
        fullParts,
      );
      expect(videos.update).toHaveBeenCalledWith(
        { id: 'video-id', status: VideoStatus.DRAFT },
        { status: VideoStatus.PROCESSING },
      );
      expect(queue.add).toHaveBeenCalledWith(
        'process-video',
        { videoId: 'video-id' },
        expect.objectContaining({ jobId: 'video-id', attempts: 3 }),
      );
      expect(result.status).toBe(VideoStatus.PROCESSING);
    });

    it('should refuse an incomplete upload and keep the draft', async () => {
      storage.listParts.mockResolvedValue([fullParts[0]]);

      await expect(
        service.completeUpload('user-id', 'abcdefghijk'),
      ).rejects.toThrow(UploadIncompleteException);
      expect(storage.completeMultipartUpload).not.toHaveBeenCalled();
      expect(videos.update).not.toHaveBeenCalled();
    });

    it('should not assemble twice when a previous attempt already did', async () => {
      storage.getObjectSize.mockResolvedValue(SIZE);

      await service.completeUpload('user-id', 'abcdefghijk');

      expect(storage.completeMultipartUpload).not.toHaveBeenCalled();
      expect(queue.add).toHaveBeenCalled();
    });

    it('should go back to draft when the job cannot be enqueued', async () => {
      queue.add.mockRejectedValue(new Error('redis down'));

      await expect(
        service.completeUpload('user-id', 'abcdefghijk'),
      ).rejects.toThrow('redis down');
      expect(videos.update).toHaveBeenLastCalledWith(
        { id: 'video-id' },
        { status: VideoStatus.DRAFT },
      );
    });

    it('should enqueue nothing when another request completed first', async () => {
      videos.update.mockResolvedValue({ affected: 0 });

      await expect(
        service.completeUpload('user-id', 'abcdefghijk'),
      ).rejects.toThrow(UploadNotPendingException);
      expect(queue.add).not.toHaveBeenCalled();
    });

    it('should refuse a video that is no longer a draft', async () => {
      videos.findOne.mockResolvedValue(draft({ status: VideoStatus.READY }));

      await expect(
        service.completeUpload('user-id', 'abcdefghijk'),
      ).rejects.toThrow(UploadNotPendingException);
    });

    it('should hide videos of other users', async () => {
      videos.findOne.mockResolvedValue(null);

      await expect(
        service.completeUpload('intruder', 'abcdefghijk'),
      ).rejects.toThrow(VideoNotFoundException);
      expect(videos.findOne).toHaveBeenCalledWith({
        where: {
          public_id: 'abcdefghijk',
          channel: { user_id: 'intruder' },
        },
      });
    });
  });
});
