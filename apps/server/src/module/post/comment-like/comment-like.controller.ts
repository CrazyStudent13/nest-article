import { Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { PostCommentLikeService } from './comment-like.service';
import { CommentLikeStatusDto, ListCommentLikeDto, ListMyCommentLikeDto } from './dto/index';
import { RequirePermission } from 'src/common/decorators/require-premission.decorator';
import { User, UserDto } from 'src/module/system/user/user.decorator';

/**
 * 评论点赞控制器
 * - 写路径（点赞/取消/批量状态）与「收到的评论赞」面向登录用户，只要求 JWT，不挂权限串
 * - 管理路径（列表/批量删除）挂 post:commentLike:* 权限串
 * 注意：/batch/:ids、/status 等静态段必须声明在 /:commentId 之前，否则会被动态段吞掉
 */
@ApiTags('评论点赞管理')
@Controller('post/commentLike')
export class PostCommentLikeController {
  constructor(private readonly commentLikeService: PostCommentLikeService) {}

  /**
   * 收到的评论赞列表（通知中心「赞和收藏」栏：他人点赞我发表的评论，服务端按登录态过滤）
   */
  @ApiOperation({ summary: '评论点赞-收到的赞列表' })
  @Get('/received/list')
  findReceivedList(@Query() query: ListMyCommentLikeDto, @User() user: UserDto) {
    return this.commentLikeService.findReceivedList(user.userId, query);
  }

  /**
   * 评论点赞管理列表（管理端）
   */
  @ApiOperation({ summary: '评论点赞-管理列表' })
  @RequirePermission('post:commentLike:list')
  @Get('/list')
  findAdminList(@Query() query: ListCommentLikeDto) {
    return this.commentLikeService.findAdminList(query);
  }

  /**
   * 批量删除点赞记录（管理端）
   */
  @ApiOperation({ summary: '评论点赞-批量删除' })
  @RequirePermission('post:commentLike:remove')
  @Delete('/batch/:ids')
  removeByIds(@Param('ids') ids: string) {
    return this.commentLikeService.removeByIds(ids.split(',').map((id) => +id));
  }

  /**
   * 批量点赞状态：当前用户在一批评论中已赞过的评论 id
   */
  @ApiOperation({ summary: '评论点赞-批量状态' })
  @Get('/status')
  status(@Query() query: CommentLikeStatusDto, @User() user: UserDto) {
    return this.commentLikeService.status(user.userId, query);
  }

  /**
   * 点赞
   */
  @ApiOperation({ summary: '评论点赞-点赞' })
  @HttpCode(200)
  @Post('/:commentId')
  like(@Param('commentId', ParseIntPipe) commentId: number, @User() user: UserDto) {
    return this.commentLikeService.like(commentId, user.userId);
  }

  /**
   * 取消点赞
   */
  @ApiOperation({ summary: '评论点赞-取消' })
  @Delete('/:commentId')
  unlike(@Param('commentId', ParseIntPipe) commentId: number, @User() user: UserDto) {
    return this.commentLikeService.unlike(commentId, user.userId);
  }
}
