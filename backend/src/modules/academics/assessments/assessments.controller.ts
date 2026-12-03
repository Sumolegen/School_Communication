import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@shared/decorators/current-user.decorator';
import { RequirePermissions } from '@shared/decorators/permissions.decorator';
import { Roles } from '@shared/decorators/roles.decorator';
import { RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import { ParseUuidPipe } from '@shared/pipes/parse-uuid.pipe';
import { AssessmentsQueryDto, CreateAssessmentDto, UpdateAssessmentDto } from './assessments.dto';
import { AssessmentsService } from './assessments.service';

@Controller('academics/assessments')
export class AssessmentsController {
  constructor(private readonly assessmentsService: AssessmentsService) {}

  @Get()
  list(@Query() query: AssessmentsQueryDto, @CurrentUser() user: AuthUser) {
    return this.assessmentsService.list(query, user);
  }

  @Roles(RoleCode.SUPER_ADMIN, RoleCode.PRINCIPAL, RoleCode.SCHOOL_ADMIN, RoleCode.VICE_PRINCIPAL, RoleCode.TEACHER)
  @RequirePermissions('EXAM_MANAGE')
  @Post()
  create(@Body() dto: CreateAssessmentDto, @CurrentUser() user: AuthUser) {
    return this.assessmentsService.create(dto, user);
  }

  @Roles(RoleCode.SUPER_ADMIN, RoleCode.PRINCIPAL, RoleCode.SCHOOL_ADMIN, RoleCode.VICE_PRINCIPAL, RoleCode.TEACHER)
  @RequirePermissions('EXAM_MANAGE')
  @Patch(':id')
  update(
    @Param('id', ParseUuidPipe) id: string,
    @Body() dto: UpdateAssessmentDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.assessmentsService.update(id, dto, user);
  }

  @Roles(RoleCode.SUPER_ADMIN, RoleCode.PRINCIPAL, RoleCode.SCHOOL_ADMIN, RoleCode.VICE_PRINCIPAL, RoleCode.TEACHER)
  @RequirePermissions('EXAM_MANAGE')
  @Delete(':id')
  remove(@Param('id', ParseUuidPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.assessmentsService.remove(id, user);
  }
}
