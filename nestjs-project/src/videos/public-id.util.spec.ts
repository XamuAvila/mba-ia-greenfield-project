import { generatePublicId } from './public-id.util';

describe('generatePublicId', () => {
  it('should return 11 url-safe characters', () => {
    expect(generatePublicId()).toMatch(/^[A-Za-z0-9_-]{11}$/);
  });

  it('should not repeat in a large sample', () => {
    const ids = new Set(Array.from({ length: 10_000 }, generatePublicId));

    expect(ids.size).toBe(10_000);
  });
});
