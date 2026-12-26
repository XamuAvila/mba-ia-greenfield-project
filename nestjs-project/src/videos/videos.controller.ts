import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Redirect,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { JwtPayload } from '../auth/auth.types';
import { Public } from '../auth/decorators/public.decorator';
import { ApiErrorEnvelope } from '../common/openapi/api-error-envelope.dto';
import { CreateVideoDto } from './dto/create-video.dto';
import {
  CreatedVideoDto,
  PublicVideoDto,
  UploadProgressDto,
  VideoStateDto,
  VideoStatusDto,
} from './dto/video-responses.dto';
import { VIDEO_THROTTLE } from './videos.constants';
import { VideosService } from './videos.service';

const errorSchema = { $ref: getSchemaPath(ApiErrorEnvelope) };

@ApiTags('videos')
@Throttle(VIDEO_THROTTLE)
@Controller('videos')
export class VideosController {
  constructor(private readonly videosService: VideosService) {}

  @Post()
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Start a video upload',
    description:
      'Pre-registers the video as a draft and returns one presigned URL per part. The bytes go straight to object storage.',
  })
  @ApiResponse({ status: 201, type: CreatedVideoDto })
  @ApiResponse({
    status: 400,
    description: 'Validation failed',
    schema: errorSchema,
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthenticated',
    schema: errorSchema,
  })
  @ApiResponse({
    status: 404,
    description: 'The user has no channel',
    schema: errorSchema,
  })
  create(
    @CurrentUser() user: JwtPayload,
    @Body() dto: CreateVideoDto,
  ): Promise<CreatedVideoDto> {
    return this.videosService.create(user.sub, dto);
  }

  @Get(':publicId/upload')
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Resume an upload',
    description: 'Lists the stored parts and signs URLs for the missing ones.',
  })
  @ApiResponse({ status: 200, type: UploadProgressDto })
  @ApiResponse({
    status: 401,
    description: 'Unauthenticated',
    schema: errorSchema,
  })
  @ApiResponse({
    status: 404,
    description: 'Video not found',
    schema: errorSchema,
  })
  @ApiResponse({
    status: 409,
    description: 'The video is no longer a draft',
    schema: errorSchema,
  })
  getUpload(
    @CurrentUser() user: JwtPayload,
    @Param('publicId') publicId: string,
  ): Promise<UploadProgressDto> {
    return this.videosService.getUpload(user.sub, publicId);
  }

  @Post(':publicId/upload/complete')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Complete an upload',
    description:
      'Assembles the parts and queues the video for background processing.',
  })
  @ApiResponse({ status: 200, type: VideoStateDto })
  @ApiResponse({
    status: 401,
    description: 'Unauthenticated',
    schema: errorSchema,
  })
  @ApiResponse({
    status: 404,
    description: 'Video not found',
    schema: errorSchema,
  })
  @ApiResponse({
    status: 409,
    description: 'The video is no longer a draft',
    schema: errorSchema,
  })
  @ApiResponse({
    status: 422,
    description: 'Parts are missing',
    schema: errorSchema,
  })
  completeUpload(
    @CurrentUser() user: JwtPayload,
    @Param('publicId') publicId: string,
  ): Promise<VideoStateDto> {
    return this.videosService.completeUpload(user.sub, publicId);
  }

  @Get(':publicId/status')
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Processing status',
    description: 'Status, duration and metadata of a video of the user.',
  })
  @ApiResponse({ status: 200, type: VideoStatusDto })
  @ApiResponse({
    status: 401,
    description: 'Unauthenticated',
    schema: errorSchema,
  })
  @ApiResponse({
    status: 404,
    description: 'Video not found',
    schema: errorSchema,
  })
  getStatus(
    @CurrentUser() user: JwtPayload,
    @Param('publicId') publicId: string,
  ): Promise<VideoStatusDto> {
    return this.videosService.getStatus(user.sub, publicId);
  }

  @Public()
  @Get(':publicId')
  @ApiOperation({
    summary: 'Video page data',
    description: 'Public data of a ready video.',
  })
  @ApiResponse({ status: 200, type: PublicVideoDto })
  @ApiResponse({
    status: 404,
    description: 'Video not found or not ready',
    schema: errorSchema,
  })
  getPublished(@Param('publicId') publicId: string): Promise<PublicVideoDto> {
    return this.videosService.getPublished(publicId);
  }

  @Public()
  @Get(':publicId/stream')
  @Redirect()
  @ApiOperation({
    summary: 'Stream a video',
    description:
      'Redirects to object storage, which serves HTTP Range requests with 206.',
  })
  @ApiResponse({ status: 302, description: 'Location of the file on storage' })
  @ApiResponse({
    status: 404,
    description: 'Video not found or not ready',
    schema: errorSchema,
  })
  async stream(@Param('publicId') publicId: string): Promise<{ url: string }> {
    return { url: await this.videosService.getStreamUrl(publicId) };
  }

  @Public()
  @Get(':publicId/download')
  @Redirect()
  @ApiOperation({
    summary: 'Download a video',
    description: 'Redirects to the original file, served as an attachment.',
  })
  @ApiResponse({ status: 302, description: 'Location of the file on storage' })
  @ApiResponse({
    status: 404,
    description: 'Video not found or not ready',
    schema: errorSchema,
  })
  async download(
    @Param('publicId') publicId: string,
  ): Promise<{ url: string }> {
    return { url: await this.videosService.getDownloadUrl(publicId) };
  }

  @Public()
  @Get(':publicId/thumbnail')
  @Redirect()
  @ApiOperation({
    summary: 'Video thumbnail',
    description: 'Redirects to the JPEG frame generated by the worker.',
  })
  @ApiResponse({ status: 302, description: 'Location of the image on storage' })
  @ApiResponse({
    status: 404,
    description: 'Video not found or not ready',
    schema: errorSchema,
  })
  async thumbnail(
    @Param('publicId') publicId: string,
  ): Promise<{ url: string }> {
    return { url: await this.videosService.getThumbnailUrl(publicId) };
  }
}
