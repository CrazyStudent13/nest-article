import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule, TypeOrmModuleOptions } from '@nestjs/typeorm';
import { resolve } from 'path';
import configuration from './config/index';
import { APP_GUARD } from '@nestjs/core';
import { JwtAuthGuard } from 'src/common/guards/auth.guard';
import { PermissionGuard } from 'src/common/guards/permission.guard';
import { RolesGuard } from './common/guards/roles.guard';

import { UploadModule } from './module/upload/upload.module';
import { SystemModule } from './module/system/system.module';
import { CommonModule } from './module/common/common.module';
import { MonitorModule } from './module/monitor/monitor.module';
import { PostModule } from './module/post/post.module';
import { AuthModule } from './module/system/auth/auth.module';

@Module({
  imports: [
    // 配置模块
    ConfigModule.forRoot({
      cache: true,
      load: [configuration],
      isGlobal: true,
      // 本地开发以仓库根 .env 为唯一事实来源（与 docker compose 同一份）。
      // pnpm --filter server 的 cwd 是 apps/server，Nest 默认只读 cwd/.env，读不到根目录那份；
      // 生产/测试仍只认进程环境变量与各自的配置，不读这个文件。
      envFilePath: process.env.NODE_ENV === 'development' ? [resolve(__dirname, '../../../.env')] : undefined,
    }),
    // 数据库
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        return {
          type: 'mysql',
          entities: [`${__dirname}/**/*.entity{.ts,.js}`],
          autoLoadEntities: true,
          keepConnectionAlive: true,
          timezone: '+08:00',
          ...config.get('db.mysql'),
        } as TypeOrmModuleOptions;
      },
    }),

    UploadModule,

    CommonModule,
    SystemModule,
    MonitorModule,
    PostModule,
    // JwtAuthGuard 以 APP_GUARD 注册在根模块，需显式取得 AuthService（AuthModule 不再 @Global）
    AuthModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
    {
      provide: APP_GUARD,
      useClass: PermissionGuard,
    },
  ],
})
export class AppModule {}
