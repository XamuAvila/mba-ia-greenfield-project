export const MAX_VIDEO_SIZE_BYTES = 10 * 1024 ** 3;
export const PART_SIZE_BYTES = 64 * 1024 ** 2;

export const VIDEO_QUEUE = 'video-processing';
export const PROCESS_VIDEO_JOB = 'process-video';
export const PROCESS_VIDEO_JOB_OPTIONS = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 5000 },
  removeOnComplete: true,
  removeOnFail: 100,
} as const;

/** Polling and playback need more than the 10 requests/min of the auth routes. */
export const VIDEO_THROTTLE = { default: { limit: 300, ttl: 60_000 } } as const;
