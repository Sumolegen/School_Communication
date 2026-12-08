import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '@shared/decorators/current-user.decorator';
import { RequirePermissions } from '@shared/decorators/permissions.decorator';
import { Roles } from '@shared/decorators/roles.decorator';
import { RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import { ParseUuidPipe } from '@shared/pipes/parse-uuid.pipe';
import { BillingFilterDto } from '../dto/billing-filter.dto';
import {
  CreateFeeRecordDto,
  CreateFeeStructureDto,
  GenerateFeeRecordsDto,
} from '../dto/create-fee-record.dto';
import { RecordPaymentDto } from '../dto/record-payment.dto';
import { UpdateFeeRecordDto, UpdateFeeStructureDto } from '../dto/update-fee-record.dto';
import { UpdatePaymentDto } from '../dto/update-payment.dto';
import { BillingService } from '../services/billing.service';
import { PaymentHistoryService } from '../services/payment-history.service';

@ApiTags('Billing')
@ApiBearerAuth('bearer')
@Controller('billing')
export class BillingController {
  constructor(
    private readonly billingService: BillingService,
    private readonly paymentHistoryService: PaymentHistoryService,
  ) {}

  @Roles(
    RoleCode.SUPER_ADMIN,
    RoleCode.PRINCIPAL,
    RoleCode.SCHOOL_ADMIN,
    RoleCode.VICE_PRINCIPAL,
    RoleCode.SECRETARY,
  )
  @RequirePermissions('BILLING_VIEW')
  @Get('dashboard')
  getDashboard(@Query() filter: BillingFilterDto, @CurrentUser() user: AuthUser) {
    return this.billingService.getDashboard(filter, user);
  }

  @Roles(
    RoleCode.SUPER_ADMIN,
    RoleCode.PRINCIPAL,
    RoleCode.SCHOOL_ADMIN,
    RoleCode.VICE_PRINCIPAL,
    RoleCode.SECRETARY,
  )
  @RequirePermissions('BILLING_REPORT_VIEW')
  @Get('reports')
  getReports(@Query() filter: BillingFilterDto, @CurrentUser() user: AuthUser) {
    return this.billingService.getReports(filter, user);
  }

  @Roles(
    RoleCode.SUPER_ADMIN,
    RoleCode.PRINCIPAL,
    RoleCode.SCHOOL_ADMIN,
    RoleCode.VICE_PRINCIPAL,
    RoleCode.SECRETARY,
  )
  @RequirePermissions('BILLING_VIEW')
  @Get('fee-structures')
  listFeeStructures(@Query() filter: BillingFilterDto, @CurrentUser() user: AuthUser) {
    return this.billingService.listFeeStructures(filter, user);
  }

  @Roles(
    RoleCode.SUPER_ADMIN,
    RoleCode.PRINCIPAL,
    RoleCode.SCHOOL_ADMIN,
    RoleCode.VICE_PRINCIPAL,
    RoleCode.SECRETARY,
  )
  @RequirePermissions('BILLING_MANAGE')
  @Post('fee-structures')
  createFeeStructure(@Body() dto: CreateFeeStructureDto, @CurrentUser() user: AuthUser) {
    return this.billingService.createFeeStructure(dto, user);
  }

  @Roles(
    RoleCode.SUPER_ADMIN,
    RoleCode.PRINCIPAL,
    RoleCode.SCHOOL_ADMIN,
    RoleCode.VICE_PRINCIPAL,
    RoleCode.SECRETARY,
  )
  @RequirePermissions('BILLING_MANAGE')
  @Patch('fee-structures/:id')
  updateFeeStructure(
    @Param('id', ParseUuidPipe) id: string,
    @Body() dto: UpdateFeeStructureDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.billingService.updateFeeStructure(id, dto, user);
  }

  @Roles(
    RoleCode.SUPER_ADMIN,
    RoleCode.PRINCIPAL,
    RoleCode.SCHOOL_ADMIN,
    RoleCode.VICE_PRINCIPAL,
    RoleCode.SECRETARY,
  )
  @RequirePermissions('BILLING_MANAGE')
  @Post('fee-structures/:id/generate-records')
  generateFromStructure(
    @Param('id', ParseUuidPipe) id: string,
    @Body() dto: GenerateFeeRecordsDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.billingService.generateFeeRecordsFromStructure(id, dto, user);
  }

  @Roles(
    RoleCode.SUPER_ADMIN,
    RoleCode.PRINCIPAL,
    RoleCode.SCHOOL_ADMIN,
    RoleCode.VICE_PRINCIPAL,
    RoleCode.SECRETARY,
    RoleCode.PARENT,
  )
  @RequirePermissions('BILLING_VIEW')
  @Get('fee-records')
  listFeeRecords(@Query() filter: BillingFilterDto, @CurrentUser() user: AuthUser) {
    return this.billingService.listFeeRecords(filter, user);
  }

  @Roles(
    RoleCode.SUPER_ADMIN,
    RoleCode.PRINCIPAL,
    RoleCode.SCHOOL_ADMIN,
    RoleCode.VICE_PRINCIPAL,
    RoleCode.SECRETARY,
  )
  @RequirePermissions('BILLING_VIEW')
  @Get('outstanding')
  listOutstandingFees(@Query() filter: BillingFilterDto, @CurrentUser() user: AuthUser) {
    return this.billingService.listOutstandingFees(filter, user);
  }

  @Roles(
    RoleCode.SUPER_ADMIN,
    RoleCode.PRINCIPAL,
    RoleCode.SCHOOL_ADMIN,
    RoleCode.VICE_PRINCIPAL,
    RoleCode.SECRETARY,
    RoleCode.PARENT,
  )
  @RequirePermissions('BILLING_VIEW')
  @Get('students/:studentId')
  getStudentFeeDetails(
    @Param('studentId', ParseUuidPipe) studentId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.billingService.getStudentFeeDetails(studentId, user);
  }

  @Roles(
    RoleCode.SUPER_ADMIN,
    RoleCode.PRINCIPAL,
    RoleCode.SCHOOL_ADMIN,
    RoleCode.VICE_PRINCIPAL,
    RoleCode.SECRETARY,
  )
  @RequirePermissions('BILLING_MANAGE')
  @Post('fee-records')
  createFeeRecord(@Body() dto: CreateFeeRecordDto, @CurrentUser() user: AuthUser) {
    return this.billingService.createFeeRecord(dto, user);
  }

  @Roles(
    RoleCode.SUPER_ADMIN,
    RoleCode.PRINCIPAL,
    RoleCode.SCHOOL_ADMIN,
    RoleCode.VICE_PRINCIPAL,
    RoleCode.SECRETARY,
  )
  @RequirePermissions('BILLING_MANAGE')
  @Patch('fee-records/:id')
  updateFeeRecord(
    @Param('id', ParseUuidPipe) id: string,
    @Body() dto: UpdateFeeRecordDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.billingService.updateFeeRecord(id, dto, user);
  }

  @Roles(
    RoleCode.SUPER_ADMIN,
    RoleCode.PRINCIPAL,
    RoleCode.SCHOOL_ADMIN,
    RoleCode.VICE_PRINCIPAL,
    RoleCode.SECRETARY,
  )
  @RequirePermissions('BILLING_MANAGE')
  @Post('payments')
  recordPayment(@Body() dto: RecordPaymentDto, @CurrentUser() user: AuthUser) {
    return this.billingService.recordPayment(dto, user);
  }

  @Roles(
    RoleCode.SUPER_ADMIN,
    RoleCode.PRINCIPAL,
    RoleCode.SCHOOL_ADMIN,
    RoleCode.VICE_PRINCIPAL,
    RoleCode.SECRETARY,
    RoleCode.PARENT,
  )
  @RequirePermissions('BILLING_VIEW')
  @Get('payments')
  listPayments(@Query() filter: BillingFilterDto, @CurrentUser() user: AuthUser) {
    return this.paymentHistoryService.listPayments(filter, user);
  }

  @Roles(
    RoleCode.SUPER_ADMIN,
    RoleCode.PRINCIPAL,
    RoleCode.SCHOOL_ADMIN,
    RoleCode.VICE_PRINCIPAL,
    RoleCode.SECRETARY,
    RoleCode.PARENT,
  )
  @RequirePermissions('BILLING_VIEW')
  @Get('payments/:id/receipt')
  getReceipt(@Param('id', ParseUuidPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.paymentHistoryService.getReceipt(id, user);
  }

  @Roles(
    RoleCode.SUPER_ADMIN,
    RoleCode.PRINCIPAL,
    RoleCode.SCHOOL_ADMIN,
    RoleCode.VICE_PRINCIPAL,
    RoleCode.SECRETARY,
  )
  @RequirePermissions('BILLING_MANAGE')
  @Patch('payments/:id')
  updatePayment(
    @Param('id', ParseUuidPipe) id: string,
    @Body() dto: UpdatePaymentDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.paymentHistoryService.updatePayment(id, dto, user);
  }

  @Roles(
    RoleCode.SUPER_ADMIN,
    RoleCode.PRINCIPAL,
    RoleCode.SCHOOL_ADMIN,
    RoleCode.VICE_PRINCIPAL,
    RoleCode.SECRETARY,
  )
  @RequirePermissions('BILLING_VIEW')
  @Get('payments/:id/audit-history')
  getPaymentAuditHistory(@Param('id', ParseUuidPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.paymentHistoryService.getPaymentAuditHistory(id, user);
  }

  @Roles(
    RoleCode.SUPER_ADMIN,
    RoleCode.PRINCIPAL,
    RoleCode.SCHOOL_ADMIN,
    RoleCode.VICE_PRINCIPAL,
    RoleCode.SECRETARY,
  )
  @RequirePermissions('BILLING_VIEW')
  @Get('audit-records')
  listAuditRecords(@Query() filter: BillingFilterDto, @CurrentUser() user: AuthUser) {
    return this.paymentHistoryService.listAuditRecords(filter, user);
  }
}
