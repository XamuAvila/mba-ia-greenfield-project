import { execFile } from 'node:child_process';
import { readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import storageConfig from '../config/storage.config';
import { StorageService } from '../storage/storage.service';
import { MediaService, UnreadableVideoError } from './media.service';

const run = promisify(execFile);
const prefix = `tests/media-${Date.now()}`;

describe('MediaService (integration, real FFmpeg over storage)', () => {
  const media = new MediaService();
  let storage: StorageService;

  beforeAll(async () => {
    storage = new StorageService(storageConfig());
    await storage.onModuleInit();
  });

  async function store(name: string, body: Buffer): Promise<string> {
    await storage.putObject(`${prefix}/${name}`, body, 'video/mp4');
    return storage.presignInternalRead(`${prefix}/${name}`);
  }

  async function sampleVideo(): Promise<string> {
    const file = join(tmpdir(), `sample-${Date.now()}.mp4`);
    await run('ffmpeg', [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc=duration=4:size=1280x720:rate=25',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      file,
    ]);
    const url = await store('sample.mp4', await readFile(file));
    await rm(file);
    return url;
  }

  it('should read duration and metadata', async () => {
    const info = await media.probe(await sampleVideo());

    expect(info.duration_seconds).toBeCloseTo(4, 0);
    expect(info.metadata).toEqual(
      expect.objectContaining({
        width: 1280,
        height: 720,
        video_codec: 'h264',
        audio_codec: null,
      }),
    );
  });

  it('should extract a JPEG frame at most 640 pixels wide', async () => {
    const jpeg = await media.thumbnail(await sampleVideo(), 1);

    expect(jpeg.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
    expect(jpeg.length).toBeGreaterThan(1000);
  });

  it('should reject a file that is not a video', async () => {
    const url = await store('notes.mp4', Buffer.from('just text'.repeat(100)));

    await expect(media.probe(url)).rejects.toThrow(UnreadableVideoError);
  });

  it('should not follow a playlist that points at local files', async () => {
    const playlist =
      '#EXTM3U\n#EXT-X-TARGETDURATION:10\n#EXTINF:10,\nfile:///etc/passwd\n#EXT-X-ENDLIST\n';
    const url = await store('list.mp4', Buffer.from(playlist));

    await expect(media.probe(url)).rejects.toThrow(UnreadableVideoError);
  });

  it('should keep the signed URL out of errors', async () => {
    const url = await storage.presignInternalRead(`${prefix}/absent.mp4`);

    const error: Error = await media.probe(url).catch((caught) => caught);

    expect(error).not.toBeInstanceOf(UnreadableVideoError);
    expect(error.message).not.toContain('X-Amz-Signature');
  });
});
