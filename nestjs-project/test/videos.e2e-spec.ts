import { readFileSync } from 'node:fs';
import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  ThrottlerStorage,
  type ThrottlerStorageService,
} from '@nestjs/throttler';
import request from 'supertest';
import type { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { AuthService } from '../src/auth/auth.service';
import { DomainExceptionFilter } from '../src/common/filters/domain-exception.filter';
import { ValidationExceptionFilter } from '../src/common/filters/validation-exception.filter';
import { cleanAllTables } from '../src/test/create-test-data-source';
import { PART_SIZE_BYTES } from '../src/videos/videos.constants';

// The test client lives inside the Compose network, unlike a real one.
process.env.S3_PUBLIC_ENDPOINT = process.env.S3_ENDPOINT ?? 'http://minio:9000';

const TEN_GIB = 10 * 1024 ** 3;

describe('Videos (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let throttler: ThrottlerStorageService;
  let owner: string;
  let intruder: string;

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(
      new DomainExceptionFilter(),
      new ValidationExceptionFilter(),
    );
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    throttler = moduleFixture.get<ThrottlerStorageService>(ThrottlerStorage);

    await cleanAllTables(dataSource);
    owner = await login('owner@example.com');
    intruder = await login('intruder@example.com');
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    throttler.storage.clear();
  });

  const http = () => request(app.getHttpServer());

  async function login(email: string): Promise<string> {
    const password = 'password123';
    const authService = app.get(AuthService);
    let token = '';
    jest
      .spyOn((authService as any).mailService, 'sendConfirmationEmail')
      .mockImplementationOnce((_e: unknown, _n: unknown, value: unknown) => {
        token = value as string;
        return Promise.resolve();
      });
    await http().post('/auth/register').send({ email, password });
    await http().get('/auth/confirm-email').query({ token });
    const res = await http().post('/auth/login').send({ email, password });
    return `Bearer ${res.body.access_token}`;
  }

  async function startUpload(sizeBytes: number, filename = 'clip.mp4') {
    const res = await http()
      .post('/videos')
      .set('Authorization', owner)
      .send({ filename, content_type: 'video/mp4', size_bytes: sizeBytes })
      .expect(201);
    return res.body;
  }

  describe('POST /videos', () => {
    it('should create a draft with signed part URLs on storage', async () => {
      const body = await startUpload(PART_SIZE_BYTES * 2 + 1);

      expect(body.status).toBe('draft');
      expect(body.public_id).toMatch(/^[A-Za-z0-9_-]{11}$/);
      expect(body.url).toContain(`/videos/${body.public_id}`);
      expect(body.upload.part_size).toBe(PART_SIZE_BYTES);
      expect(body.upload.parts).toHaveLength(3);
      expect(new URL(body.upload.parts[0].url).host).toBe(
        new URL(process.env.S3_PUBLIC_ENDPOINT!).host,
      );
      const [row] = await dataSource.query(
        'SELECT status, title FROM videos WHERE public_id = $1',
        [body.public_id],
      );
      expect(row).toEqual({ status: 'draft', title: 'clip.mp4' });
    });

    it('should accept exactly 10 GiB without receiving any byte of it', async () => {
      const body = await startUpload(TEN_GIB);

      expect(body.upload.parts).toHaveLength(160);
    });

    it('should refuse more than 10 GiB', async () => {
      const res = await http()
        .post('/videos')
        .set('Authorization', owner)
        .send({
          filename: 'big.mp4',
          content_type: 'video/mp4',
          size_bytes: TEN_GIB + 1,
        })
        .expect(400);

      expect(res.body.error).toBe('VALIDATION_ERROR');
    });

    it('should refuse a content type that is not video', async () => {
      await http()
        .post('/videos')
        .set('Authorization', owner)
        .send({
          filename: 'a.pdf',
          content_type: 'application/pdf',
          size_bytes: 1,
        })
        .expect(400);
    });

    it('should require authentication', async () => {
      await http().post('/videos').send({}).expect(401);
    });
  });

  describe('upload resume and completion', () => {
    it('should list missing parts and refuse to complete without them', async () => {
      const { public_id, upload } = await startUpload(PART_SIZE_BYTES + 3);
      await fetch(upload.parts[1].url, { method: 'PUT', body: 'end' });

      const resume = await http()
        .get(`/videos/${public_id}/upload`)
        .set('Authorization', owner)
        .expect(200);
      expect(resume.body.uploaded_parts).toEqual([{ part_number: 2, size: 3 }]);
      expect(
        resume.body.parts.map((p: { part_number: number }) => p.part_number),
      ).toEqual([1]);

      const res = await http()
        .post(`/videos/${public_id}/upload/complete`)
        .set('Authorization', owner)
        .expect(422);
      expect(res.body.error).toBe('UPLOAD_INCOMPLETE');
      const status = await http()
        .get(`/videos/${public_id}/status`)
        .set('Authorization', owner)
        .expect(200);
      expect(status.body.status).toBe('draft');
    });

    it('should hide the video from other users', async () => {
      const { public_id } = await startUpload(10);

      for (const [method, path] of [
        ['get', 'upload'],
        ['post', 'upload/complete'],
        ['get', 'status'],
      ] as const) {
        const res = await http()
          [method](`/videos/${public_id}/${path}`)
          .set('Authorization', intruder)
          .expect(404);
        expect(res.body.error).toBe('VIDEO_NOT_FOUND');
      }
    });

    it('should complete once and refuse a second completion', async () => {
      const { public_id, upload } = await startUpload(5);
      await fetch(upload.parts[0].url, { method: 'PUT', body: 'bytes' });

      const res = await http()
        .post(`/videos/${public_id}/upload/complete`)
        .set('Authorization', owner)
        .expect(200);
      expect(res.body).toEqual({ public_id, status: 'processing' });

      const again = await http()
        .post(`/videos/${public_id}/upload/complete`)
        .set('Authorization', owner)
        .expect(409);
      expect(again.body.error).toBe('UPLOAD_NOT_PENDING');
    });
  });

  describe('processing by the video-worker service', () => {
    const sample = readFileSync('bruno/fixtures/sample.mp4');

    async function uploadAndComplete(bytes: Buffer): Promise<string> {
      const { public_id, upload } = await startUpload(bytes.length);
      await fetch(upload.parts[0].url, {
        method: 'PUT',
        body: new Uint8Array(bytes),
      });
      await http()
        .post(`/videos/${public_id}/upload/complete`)
        .set('Authorization', owner)
        .expect(200);
      return public_id;
    }

    async function waitUntilProcessed(publicId: string) {
      for (let attempt = 0; attempt < 120; attempt += 1) {
        throttler.storage.clear();
        const res = await http()
          .get(`/videos/${publicId}/status`)
          .set('Authorization', owner)
          .expect(200);
        if (res.body.status !== 'processing') {
          return res.body;
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      throw new Error(
        'The video is still processing: is the video-worker service up?',
      );
    }

    it('should reach ready with duration, metadata and thumbnail', async () => {
      const publicId = await uploadAndComplete(sample);

      const video = await waitUntilProcessed(publicId);

      expect(video.status).toBe('ready');
      expect(video.failure_reason).toBeNull();
      expect(video.duration_seconds).toBeCloseTo(3, 0);
      expect(video.metadata).toEqual(
        expect.objectContaining({
          width: 320,
          height: 240,
          video_codec: 'h264',
          audio_codec: 'aac',
        }),
      );
      const [row] = await dataSource.query(
        'SELECT thumbnail_key FROM videos WHERE public_id = $1',
        [publicId],
      );
      expect(row.thumbnail_key).toMatch(/thumbnail\.jpg$/);
    }, 60_000);

    it('should end in error for a file that is not a video', async () => {
      const publicId = await uploadAndComplete(Buffer.from('not a video'));

      const video = await waitUntilProcessed(publicId);

      expect(video.status).toBe('error');
      expect(video.failure_reason).toBe('The file is not a readable video');
    }, 60_000);
  });

  describe('public delivery', () => {
    const sample = readFileSync('bruno/fixtures/sample.mp4');
    const routes = ['', '/stream', '/download', '/thumbnail'];
    let publicId: string;

    beforeAll(async () => {
      throttler.storage.clear();
      const started = await startUpload(sample.length, 'holiday.mp4');
      publicId = started.public_id;
      await fetch(started.upload.parts[0].url, {
        method: 'PUT',
        body: new Uint8Array(sample),
      });
      await http()
        .post(`/videos/${publicId}/upload/complete`)
        .set('Authorization', owner)
        .expect(200);
      for (let attempt = 0; attempt < 120; attempt += 1) {
        const [row] = await dataSource.query(
          'SELECT status FROM videos WHERE public_id = $1',
          [publicId],
        );
        if (row.status === 'ready') {
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      throw new Error('The video did not become ready');
    }, 60_000);

    it('should describe a ready video to anyone', async () => {
      const res = await http().get(`/videos/${publicId}`).expect(200);

      expect(res.body).toEqual(
        expect.objectContaining({
          public_id: publicId,
          title: 'holiday.mp4',
          channel: { nickname: 'owner', name: 'owner' },
          url: expect.stringContaining(`/videos/${publicId}`),
          stream_url: expect.stringContaining(`/videos/${publicId}/stream`),
          download_url: expect.stringContaining(`/videos/${publicId}/download`),
          thumbnail_url: expect.stringContaining(
            `/videos/${publicId}/thumbnail`,
          ),
        }),
      );
      expect(res.body).not.toHaveProperty('storage_key');
    });

    it('should stream by redirecting to storage, which serves ranges', async () => {
      const res = await http().get(`/videos/${publicId}/stream`).expect(302);

      const range = await fetch(res.headers.location, {
        headers: { Range: 'bytes=100-199' },
      });

      expect(range.status).toBe(206);
      expect(range.headers.get('content-range')).toBe(
        `bytes 100-199/${sample.length}`,
      );
      expect(range.headers.get('content-type')).toBe('video/mp4');
      expect(Buffer.from(await range.arrayBuffer())).toEqual(
        sample.subarray(100, 200),
      );
    });

    it('should download the original file as an attachment', async () => {
      const res = await http().get(`/videos/${publicId}/download`).expect(302);

      const file = await fetch(res.headers.location);

      expect(file.headers.get('content-disposition')).toBe(
        "attachment; filename*=UTF-8''holiday.mp4",
      );
      expect(Buffer.from(await file.arrayBuffer())).toEqual(sample);
    });

    it('should serve the generated thumbnail', async () => {
      const res = await http().get(`/videos/${publicId}/thumbnail`).expect(302);

      const image = await fetch(res.headers.location);

      expect(image.headers.get('content-type')).toBe('image/jpeg');
    });

    it('should answer 404 on every public route of a draft', async () => {
      const { public_id } = await startUpload(10);

      for (const route of routes) {
        const res = await http()
          .get(`/videos/${public_id}${route}`)
          .expect(404);
        expect(res.body.error).toBe('VIDEO_NOT_FOUND');
      }
    });

    it('should answer 404 for an unknown id', async () => {
      for (const route of routes) {
        await http().get(`/videos/nope1234567${route}`).expect(404);
      }
    });
  });
});
