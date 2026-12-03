import { ArgumentsHost, Catch, ExceptionFilter, HttpStatus, Logger } from '@nestjs/common';
import { isTransientDbConnectionError } from '@config/prisma.service';
import { Prisma } from '@prisma/client';
import { Request, Response } from 'express';

@Catch(Prisma.PrismaClientKnownRequestError)
export class PrismaExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(PrismaExceptionFilter.name);

  catch(exception: Prisma.PrismaClientKnownRequestError, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    if (isTransientDbConnectionError(exception)) {
      this.logger.warn(exception.message);
      response.status(HttpStatus.SERVICE_UNAVAILABLE).json({
        success: false,
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        error: 'ServiceUnavailable',
        message: 'Database connection temporarily unavailable. Please check network connectivity and retry.',
        timestamp: new Date().toISOString(),
        path: request.url,
      });
      return;
    }

    let status = HttpStatus.BAD_REQUEST;
    let message = 'Database request error';
    let error = exception.code;

    switch (exception.code) {
      case 'P2002':
        status = HttpStatus.CONFLICT;
        message = 'A record with these unique details already exists.';
        break;
      case 'P2003':
        status = HttpStatus.BAD_REQUEST;
        message = 'Referenced record does not exist or violates foreign key constraints.';
        break;
      case 'P2025':
        status = HttpStatus.NOT_FOUND;
        message = 'Requested record was not found.';
        break;
      default:
        error = exception.code;
        message = exception.message;
        break;
    }

    response.status(status).json({
      success: false,
      statusCode: status,
      error,
      message,
      timestamp: new Date().toISOString(),
      path: request.url,
    });
  }
}
