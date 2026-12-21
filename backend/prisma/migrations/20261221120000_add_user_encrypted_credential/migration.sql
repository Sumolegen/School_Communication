-- Safe, non-destructive migration to store encrypted user credentials for Super Admin view
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "pin_or_password_encrypted" TEXT;
