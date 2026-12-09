-- Safe, non-destructive migration to add BILLING_STAFF role
ALTER TYPE "RoleCode" ADD VALUE IF NOT EXISTS 'BILLING_STAFF';
