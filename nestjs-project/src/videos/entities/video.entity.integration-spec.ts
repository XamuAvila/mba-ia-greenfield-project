import { DataSource, Repository } from 'typeorm';
import { RefreshToken } from '../../auth/entities/refresh-token.entity';
import { VerificationToken } from '../../auth/entities/verification-token.entity';
import { Channel } from '../../channels/entities/channel.entity';
import {
  cleanAllTables,
  createTestDataSource,
} from '../../test/create-test-data-source';
import { User } from '../../users/entities/user.entity';
import { Video, VideoStatus } from './video.entity';

const ALL_ENTITIES = [User, Channel, RefreshToken, VerificationToken, Video];
const TEN_GIB = 10 * 1024 ** 3;

describe('Video entity (integration)', () => {
  let dataSource: DataSource;
  let videos: Repository<Video>;
  let channel: Channel;

  const draft = (overrides: Partial<Video> = {}): Partial<Video> => ({
    public_id: 'abcdefghijk',
    channel_id: channel.id,
    title: 'Sample',
    original_filename: 'sample.mp4',
    content_type: 'video/mp4',
    size_bytes: 1024,
    storage_key: 'videos/x/original',
    ...overrides,
  });

  beforeAll(async () => {
    dataSource = createTestDataSource(ALL_ENTITIES);
    await dataSource.initialize();
    videos = dataSource.getRepository(Video);
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  beforeEach(async () => {
    await cleanAllTables(dataSource);
    const user = await dataSource
      .getRepository(User)
      .save({ email: 'video@example.com', password: 'hashed' });
    channel = await dataSource
      .getRepository(Channel)
      .save({ name: 'video', nickname: 'video', user_id: user.id });
  });

  it('should default to draft with empty processing results', async () => {
    const { id } = await videos.save(draft());
    const saved = await videos.findOneByOrFail({ id });

    expect(saved.status).toBe(VideoStatus.DRAFT);
    expect(saved.duration_seconds).toBeNull();
    expect(saved.metadata).toBeNull();
    expect(saved.thumbnail_key).toBeNull();
    expect(saved.failure_reason).toBeNull();
  });

  it('should keep a 10 GiB size as a number', async () => {
    const { id } = await videos.save(draft({ size_bytes: TEN_GIB }));

    expect((await videos.findOneByOrFail({ id })).size_bytes).toBe(TEN_GIB);
  });

  it('should reject a duplicated public_id', async () => {
    await videos.insert(draft());

    await expect(videos.insert(draft())).rejects.toThrow(/duplicate key/);
  });

  it('should reject a video without an existing channel', async () => {
    await expect(
      videos.insert(
        draft({ channel_id: '00000000-0000-0000-0000-000000000000' }),
      ),
    ).rejects.toThrow(/foreign key/);
  });

  it('should be reachable from its channel', async () => {
    await videos.insert(draft());

    const loaded = await dataSource.getRepository(Channel).findOneOrFail({
      where: { id: channel.id },
      relations: { videos: true },
    });

    expect(loaded.videos).toHaveLength(1);
  });
});
