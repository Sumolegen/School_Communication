-- Safe, non-destructive migration for Billing Module

-- 1. Create enums safely
DO $$ BEGIN
  CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "BillingPaymentStatus" AS ENUM ('PENDING', 'PARTIALLY_PAID', 'PAID', 'OVERPAID');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- 2. Create fee_structures table
CREATE TABLE IF NOT EXISTS "fee_structures" (
  "id" TEXT NOT NULL,
  "school_id" TEXT NOT NULL,
  "academic_year_id" TEXT NOT NULL,
  "class_id" TEXT NOT NULL,
  "fee_category" TEXT NOT NULL,
  "amount" DOUBLE PRECISION NOT NULL,
  "description" TEXT,
  "due_date" DATE,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "fee_structures_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "fee_structures_school_id_academic_year_id_class_id_fee_category_key"
  ON "fee_structures"("school_id", "academic_year_id", "class_id", "fee_category");

CREATE INDEX IF NOT EXISTS "fee_structures_school_id_class_id_academic_year_id_idx"
  ON "fee_structures"("school_id", "class_id", "academic_year_id");

DO $$ BEGIN
  ALTER TABLE "fee_structures"
    ADD CONSTRAINT "fee_structures_school_id_fkey"
    FOREIGN KEY ("school_id") REFERENCES "schools"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "fee_structures"
    ADD CONSTRAINT "fee_structures_academic_year_id_fkey"
    FOREIGN KEY ("academic_year_id") REFERENCES "academic_years"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "fee_structures"
    ADD CONSTRAINT "fee_structures_class_id_fkey"
    FOREIGN KEY ("class_id") REFERENCES "school_classes"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- 3. Create fee_records table
CREATE TABLE IF NOT EXISTS "fee_records" (
  "id" TEXT NOT NULL,
  "school_id" TEXT NOT NULL,
  "student_id" TEXT NOT NULL,
  "fee_structure_id" TEXT,
  "admission_no" TEXT NOT NULL,
  "student_name" TEXT NOT NULL,
  "class_id" TEXT NOT NULL,
  "class_name" TEXT NOT NULL,
  "section_id" TEXT NOT NULL,
  "section_name" TEXT NOT NULL,
  "academic_year_id" TEXT NOT NULL,
  "academic_year_name" TEXT NOT NULL,
  "fee_category" TEXT NOT NULL,
  "total_fee_amount" DOUBLE PRECISION NOT NULL,
  "discount_amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "final_fee_amount" DOUBLE PRECISION NOT NULL,
  "amount_paid" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "balance_amount" DOUBLE PRECISION NOT NULL,
  "payment_status" "BillingPaymentStatus" NOT NULL DEFAULT 'PENDING',
  "due_date" DATE,
  "remarks" TEXT,
  "created_by_id" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "fee_records_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "fee_records_school_id_student_id_academic_year_id_fee_category_key"
  ON "fee_records"("school_id", "student_id", "academic_year_id", "fee_category");

CREATE INDEX IF NOT EXISTS "fee_records_school_id_class_id_payment_status_idx"
  ON "fee_records"("school_id", "class_id", "payment_status");

CREATE INDEX IF NOT EXISTS "fee_records_school_id_student_id_academic_year_id_idx"
  ON "fee_records"("school_id", "student_id", "academic_year_id");

CREATE INDEX IF NOT EXISTS "fee_records_school_id_academic_year_id_fee_category_idx"
  ON "fee_records"("school_id", "academic_year_id", "fee_category");

DO $$ BEGIN
  ALTER TABLE "fee_records"
    ADD CONSTRAINT "fee_records_school_id_fkey"
    FOREIGN KEY ("school_id") REFERENCES "schools"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "fee_records"
    ADD CONSTRAINT "fee_records_student_id_fkey"
    FOREIGN KEY ("student_id") REFERENCES "student_profiles"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "fee_records"
    ADD CONSTRAINT "fee_records_fee_structure_id_fkey"
    FOREIGN KEY ("fee_structure_id") REFERENCES "fee_structures"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "fee_records"
    ADD CONSTRAINT "fee_records_class_id_fkey"
    FOREIGN KEY ("class_id") REFERENCES "school_classes"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "fee_records"
    ADD CONSTRAINT "fee_records_section_id_fkey"
    FOREIGN KEY ("section_id") REFERENCES "sections"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "fee_records"
    ADD CONSTRAINT "fee_records_academic_year_id_fkey"
    FOREIGN KEY ("academic_year_id") REFERENCES "academic_years"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "fee_records"
    ADD CONSTRAINT "fee_records_created_by_id_fkey"
    FOREIGN KEY ("created_by_id") REFERENCES "users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- 4. Create payment_records table
CREATE TABLE IF NOT EXISTS "payment_records" (
  "id" TEXT NOT NULL,
  "school_id" TEXT NOT NULL,
  "student_id" TEXT NOT NULL,
  "fee_record_id" TEXT NOT NULL,
  "receipt_number" TEXT NOT NULL,
  "amount_paid" DOUBLE PRECISION NOT NULL,
  "payment_method" "PaymentMethod" NOT NULL,
  "reference_number" TEXT,
  "remarks" TEXT,
  "paid_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "payment_date" TEXT NOT NULL,
  "payment_time" TEXT NOT NULL,
  "recorded_by_id" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payment_records_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "payment_records_receipt_number_key"
  ON "payment_records"("receipt_number");

CREATE INDEX IF NOT EXISTS "payment_records_school_id_fee_record_id_idx"
  ON "payment_records"("school_id", "fee_record_id");

CREATE INDEX IF NOT EXISTS "payment_records_school_id_student_id_paid_at_idx"
  ON "payment_records"("school_id", "student_id", "paid_at");

CREATE INDEX IF NOT EXISTS "payment_records_school_id_paid_at_idx"
  ON "payment_records"("school_id", "paid_at");

DO $$ BEGIN
  ALTER TABLE "payment_records"
    ADD CONSTRAINT "payment_records_school_id_fkey"
    FOREIGN KEY ("school_id") REFERENCES "schools"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "payment_records"
    ADD CONSTRAINT "payment_records_student_id_fkey"
    FOREIGN KEY ("student_id") REFERENCES "student_profiles"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "payment_records"
    ADD CONSTRAINT "payment_records_fee_record_id_fkey"
    FOREIGN KEY ("fee_record_id") REFERENCES "fee_records"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "payment_records"
    ADD CONSTRAINT "payment_records_recorded_by_id_fkey"
    FOREIGN KEY ("recorded_by_id") REFERENCES "users"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- 5. Create payment_audit_records table
CREATE TABLE IF NOT EXISTS "payment_audit_records" (
  "id" TEXT NOT NULL,
  "school_id" TEXT NOT NULL,
  "payment_id" TEXT NOT NULL,
  "fee_record_id" TEXT NOT NULL,
  "student_id" TEXT NOT NULL,
  "previous_amount" DOUBLE PRECISION NOT NULL,
  "updated_amount" DOUBLE PRECISION NOT NULL,
  "previous_payment_method" "PaymentMethod" NOT NULL,
  "updated_payment_method" "PaymentMethod" NOT NULL,
  "previous_reference_number" TEXT,
  "updated_reference_number" TEXT,
  "previous_remarks" TEXT,
  "updated_remarks" TEXT,
  "modified_by_id" TEXT NOT NULL,
  "modified_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "modification_date" TEXT NOT NULL,
  "modification_time" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  CONSTRAINT "payment_audit_records_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "payment_audit_records_school_id_payment_id_modified_at_idx"
  ON "payment_audit_records"("school_id", "payment_id", "modified_at");

CREATE INDEX IF NOT EXISTS "payment_audit_records_school_id_modified_at_idx"
  ON "payment_audit_records"("school_id", "modified_at");

DO $$ BEGIN
  ALTER TABLE "payment_audit_records"
    ADD CONSTRAINT "payment_audit_records_school_id_fkey"
    FOREIGN KEY ("school_id") REFERENCES "schools"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "payment_audit_records"
    ADD CONSTRAINT "payment_audit_records_payment_id_fkey"
    FOREIGN KEY ("payment_id") REFERENCES "payment_records"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "payment_audit_records"
    ADD CONSTRAINT "payment_audit_records_student_id_fkey"
    FOREIGN KEY ("student_id") REFERENCES "student_profiles"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "payment_audit_records"
    ADD CONSTRAINT "payment_audit_records_modified_by_id_fkey"
    FOREIGN KEY ("modified_by_id") REFERENCES "users"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- 6. Seed billing RBAC permissions cleanly without disrupting existing data
INSERT INTO "permissions" ("id", "code", "module", "description", "created_at", "updated_at")
VALUES
  (gen_random_uuid()::text, 'BILLING_VIEW', 'billing', 'View authorized billing dashboards, student fees, and payment history', NOW(), NOW()),
  (gen_random_uuid()::text, 'BILLING_MANAGE', 'billing', 'Manage fee structures, student fee records, and manual payment entries', NOW(), NOW()),
  (gen_random_uuid()::text, 'BILLING_REPORT_VIEW', 'billing', 'View financial collection and outstanding fee reports', NOW(), NOW())
ON CONFLICT ("code") DO UPDATE SET
  "module" = EXCLUDED."module",
  "description" = EXCLUDED."description",
  "updated_at" = NOW();

INSERT INTO "role_permissions" ("role_id", "permission_id", "created_at")
SELECT r."id", p."id", NOW()
FROM "roles" r
CROSS JOIN "permissions" p
WHERE (
  (r."code" IN ('SUPER_ADMIN', 'PRINCIPAL', 'SCHOOL_ADMIN', 'VICE_PRINCIPAL', 'SECRETARY')
    AND p."code" IN ('BILLING_VIEW', 'BILLING_MANAGE', 'BILLING_REPORT_VIEW'))
  OR
  (r."code" = 'PARENT' AND p."code" = 'BILLING_VIEW')
)
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
