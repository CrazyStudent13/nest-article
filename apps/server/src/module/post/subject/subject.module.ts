import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PostSubjectService } from './subject.service';
import { PostSubjectController } from './subject.controller';
import { PostSubjectEntity } from './entities/subject.entity';
import { PostSubjectSubEntity } from './entities/subject-sub.entity';
import { PostArticleEntity } from '../article/entities/article.entity';
import { UserRestrictionModule } from 'src/module/system/restriction/user-restriction.module';

@Module({
  imports: [TypeOrmModule.forFeature([PostSubjectEntity, PostSubjectSubEntity, PostArticleEntity]), UserRestrictionModule],
  controllers: [PostSubjectController],
  providers: [PostSubjectService],
  exports: [PostSubjectService],
})
export class PostSubjectModule {}
