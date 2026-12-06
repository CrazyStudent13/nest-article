import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OperlogService } from './operlog.service';
import { OperlogController } from './operlog.controller';
import { SysOperlogEntity } from './entities/operlog.entity';
import { IpLocationModule } from 'src/module/common/ip-location/ip-location.module';
@Module({
  imports: [
    TypeOrmModule.forFeature([SysOperlogEntity]),
    // 显式依赖（@Global 拆除后）：IpLocationService（IP 归属地查询）
    IpLocationModule,
  ],
  controllers: [OperlogController],
  providers: [OperlogService],
  exports: [OperlogService],
})
export class OperlogModule {}
