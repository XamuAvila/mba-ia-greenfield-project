import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Injectable } from '@nestjs/common';
import type { VideoMetadata } from '../videos/entities/video.entity';

const run = promisify(execFile);

/**
 * The input is a file uploaded by a user: no `file:` access (a playlist could
 * point at the worker's disk) and only container demuxers.
 */
const UNTRUSTED_INPUT = [
  '-protocol_whitelist',
  'http,https,tcp,tls',
  '-format_whitelist',
  'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,flv,mpegts,mpeg,ogg,asf',
];

const INVALID_INPUT =
  /Invalid data found|moov atom not found|not on whitelist|Invalid argument/;
const TIMEOUT_MS = 10 * 60 * 1000;
const MAX_OUTPUT_BYTES = 10 * 1024 * 1024;

export const UNREADABLE_VIDEO_MESSAGE = 'The file is not a readable video';

export class UnreadableVideoError extends Error {
  constructor() {
    super(UNREADABLE_VIDEO_MESSAGE);
    this.name = 'UnreadableVideoError';
  }
}

export interface MediaInfo {
  duration_seconds: number;
  metadata: VideoMetadata;
}

interface ProbeStream {
  codec_type: string;
  codec_name: string;
  width?: number;
  height?: number;
  duration?: string;
}

interface ProbeOutput {
  format?: { format_name: string; duration?: string; bit_rate?: string };
  streams?: ProbeStream[];
}

@Injectable()
export class MediaService {
  async probe(url: string): Promise<MediaInfo> {
    const output = await this.exec('ffprobe', url, [
      '-v',
      'error',
      ...UNTRUSTED_INPUT,
      '-print_format',
      'json',
      '-show_format',
      '-show_streams',
      url,
    ]);
    const { format, streams = [] } = JSON.parse(
      output.toString(),
    ) as ProbeOutput;
    const video = streams.find((stream) => stream.codec_type === 'video');
    const duration = Number(format?.duration ?? video?.duration);
    if (!(format && video && duration > 0)) {
      throw new UnreadableVideoError();
    }
    const audio = streams.find((stream) => stream.codec_type === 'audio');
    return {
      duration_seconds: duration,
      metadata: {
        width: video.width as number,
        height: video.height as number,
        video_codec: video.codec_name,
        audio_codec: audio?.codec_name ?? null,
        container: format.format_name,
        bit_rate: format.bit_rate ? Number(format.bit_rate) : null,
      },
    };
  }

  /** One frame as JPEG, seeking over HTTP instead of downloading the file. */
  thumbnail(url: string, atSeconds: number): Promise<Buffer> {
    return this.exec('ffmpeg', url, [
      '-v',
      'error',
      ...UNTRUSTED_INPUT,
      '-ss',
      atSeconds.toFixed(3),
      '-i',
      url,
      '-frames:v',
      '1',
      '-vf',
      "scale='min(640,iw)':-2",
      '-f',
      'image2pipe',
      '-c:v',
      'mjpeg',
      'pipe:1',
    ]);
  }

  private async exec(
    binary: string,
    url: string,
    args: string[],
  ): Promise<Buffer> {
    try {
      const { stdout } = await run(binary, args, {
        encoding: 'buffer',
        timeout: TIMEOUT_MS,
        maxBuffer: MAX_OUTPUT_BYTES,
      });
      return stdout;
    } catch (error) {
      // The original error carries the command line, hence the signed URL.
      const stderr = String((error as { stderr?: Buffer }).stderr ?? '')
        .replaceAll(url, '<input>')
        .trim();
      if (INVALID_INPUT.test(stderr)) {
        // biome-ignore lint/style/useErrorCause: the cause carries the signed URL.
        throw new UnreadableVideoError();
      }
      // biome-ignore lint/style/useErrorCause: the cause carries the signed URL.
      throw new Error(`${binary} failed: ${stderr || 'no output'}`);
    }
  }
}
