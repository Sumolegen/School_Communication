import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@shared/decorators/current-user.decorator';
import { RequirePermissions } from '@shared/decorators/permissions.decorator';
import { Roles } from '@shared/decorators/roles.decorator';
import { RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import { ParseUuidPipe } from '@shared/pipes/parse-uuid.pipe';
import { CreateParentDto, ParentsQueryDto, UpdateParentDto } from './parents.dto';
import { ParentsService } from './parents.service';

@Controller('parents')
export class ParentsController {
  constructor(private readonly parentsService: ParentsService) {}

  @Roles(
    RoleCode.SUPER_ADMIN,
    RoleCode.PRINCIPAL,
    RoleCode.SCHOOL_ADMIN,
    RoleCode.VICE_PRINCIPAL,
    RoleCode.SECRETARY,
  )
  @RequirePermissions('PARENT_VIEW')
  @Get()
  findAll(@Query() query: ParentsQueryDto, @CurrentUser() user: AuthUser) {
    return this.parentsService.findAll(query, user);
  }

  @Roles(
    RoleCode.SUPER_ADMIN,
    RoleCode.PRINCIPAL,
    RoleCode.SCHOOL_ADMIN,
    RoleCode.VICE_PRINCIPAL,
    RoleCode.SECRETARY,
  )
  @RequirePermissions('PARENT_VIEW')
  @Get(':id')
  findOne(@Param('id', ParseUuidPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.parentsService.findOne(id, user);
  }

  @Roles(
    RoleCode.SUPER_ADMIN,
    RoleCode.PRINCIPAL,
    RoleCode.SCHOOL_ADMIN,
    RoleCode.VICE_PRINCIPAL,
    RoleCode.SECRETARY,
  )
  @RequirePermissions('PARENT_MANAGE')
  @Post()
  create(@Body() dto: CreateParentDto, @CurrentUser() user: AuthUser) {
    return this.parentsService.create(dto, user);
  }

  @Roles(
    RoleCode.SUPER_ADMIN,
    RoleCode.PRINCIPAL,
    RoleCode.SCHOOL_ADMIN,
    RoleCode.VICE_PRINCIPAL,
    RoleCode.SECRETARY,
  )
  @RequirePermissions('PARENT_MANAGE')
  @Patch(':id')
  update(
    @Param('id', ParseUuidPipe) id: string,
    @Body() dto: UpdateParentDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.parentsService.update(id, dto, user);
  }
}
