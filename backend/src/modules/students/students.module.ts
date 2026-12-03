import { Module } from '@nestjs/common';
import { ClassesController } from './classes/classes.controller';
import { ClassesService } from './classes/classes.service';
import { ParentsController } from './parents/parents.controller';
import { ParentsService } from './parents/parents.service';
import { ProfilesController } from './profiles/profiles.controller';
import { ProfilesService } from './profiles/profiles.service';

@Module({
  controllers: [ClassesController, ProfilesController, ParentsController],
  providers: [ClassesService, ProfilesService, ParentsService],
  exports: [ClassesService, ProfilesService, ParentsService],
})
export class StudentsModule {}
