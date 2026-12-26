import storageConfig from '../config/storage.config';
import { StorageService } from './storage.service';

const PART = 5 * 1024 * 1024; // smallest part S3 accepts before the last one

describe('StorageService (integration, MinIO)', () => {
  let storage: StorageService;
  const key = `tests/${Date.now()}/original`;

  beforeAll(async () => {
    // The test process runs inside the network: clients and services share it.
    const config = storageConfig();
    storage = new StorageService({
      ...config,
      publicEndpoint: config.endpoint,
    });
    await storage.onModuleInit();
  });

  it('should assemble parts sent straight to storage and serve ranges', async () => {
    const uploadId = await storage.createMultipartUpload(key, 'video/mp4');
    for (const [partNumber, body] of [
      [1, Buffer.alloc(PART, 'a')],
      [2, Buffer.from('tail')],
    ] as const) {
      const url = await storage.presignUploadPart(key, uploadId, partNumber);
      const response = await fetch(url, { method: 'PUT', body });
      expect(response.status).toBe(200);
    }

    const parts = await storage.listParts(key, uploadId);
    expect(parts.map((part) => part.size)).toEqual([PART, 4]);
    expect(await storage.getObjectSize(key)).toBeNull();

    await storage.completeMultipartUpload(key, uploadId, parts);

    expect(await storage.getObjectSize(key)).toBe(PART + 4);
    const range = await fetch(await storage.presignDownload(key), {
      headers: { Range: `bytes=${PART}-` },
    });
    expect(range.status).toBe(206);
    expect(await range.text()).toBe('tail');
  });

  it('should sign the content disposition of a download', async () => {
    await storage.putObject(`${key}.txt`, Buffer.from('x'), 'text/plain');

    const url = await storage.presignDownload(`${key}.txt`, {
      filename: 'férias "1".mp4',
    });
    const response = await fetch(url);

    expect(response.headers.get('content-disposition')).toBe(
      "attachment; filename*=UTF-8''f%C3%A9rias%20%221%22.mp4",
    );
  });
});
