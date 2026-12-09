import { Module } from '@nestjs/common';
import { IpLocationService } from './ip-location.service';

@Module({
  providers: [IpLocationService],
  exports: [IpLocationService],
})
export class IpLocationModule {}
