-- Safe, non-destructive migration for Staff Hierarchy, RBAC & Class Management

-- 1. Extend RoleCode enum safely
ALTER TYPE "RoleCode" ADD VALUE IF NOT EXISTS 'PRINCIPAL';
ALTER TYPE "RoleCode" ADD VALUE IF NOT EXISTS 'VICE_PRINCIPAL';
ALTER TYPE "RoleCode" ADD VALUE IF NOT EXISTS 'SECRETARY';

-- 2. Create StudentStatus enum
DO $$ BEGIN
  CREATE TYPE "StudentStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'TRANSFERRED');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- 3. Add is_active to school_classes
ALTER TABLE "school_classes"
  ADD COLUMN IF NOT EXISTS "is_active" BOOLEAN NOT NULL DEFAULT true;

CREATE INDEX IF NOT EXISTS "school_classes_school_id_is_active_idx"
  ON "school_classes"("school_id", "is_active");

-- 4. Add status to student_profiles and backfill from is_active
ALTER TABLE "student_profiles"
  ADD COLUMN IF NOT EXISTS "status" "StudentStatus" NOT NULL DEFAULT 'ACTIVE';

UPDATE "student_profiles"
SET "status" = CASE WHEN "is_active" = true THEN 'ACTIVE'::"StudentStatus" ELSE 'INACTIVE'::"StudentStatus" END
WHERE "is_active" = false AND "status" = 'ACTIVE'::"StudentStatus";

-- 5. Add hierarchy reporting link to staff_profiles
ALTER TABLE "staff_profiles"
  ADD COLUMN IF NOT EXISTS "reports_to_id" TEXT;

CREATE INDEX IF NOT EXISTS "staff_profiles_school_id_reports_to_id_idx"
  ON "staff_profiles"("school_id", "reports_to_id");

DO $$ BEGIN
  ALTER TABLE "staff_profiles"
    ADD CONSTRAINT "staff_profiles_reports_to_id_fkey"
    FOREIGN KEY ("reports_to_id") REFERENCES "staff_profiles"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- 6. Create secretary_class_assignments table
CREATE TABLE IF NOT EXISTS "secretary_class_assignments" (
  "id" TEXT NOT NULL,
  "school_id" TEXT NOT NULL,
  "staff_id" TEXT NOT NULL,
  "class_id" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "secretary_class_assignments_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "secretary_class_assignments_staff_id_class_id_key"
  ON "secretary_class_assignments"("staff_id", "class_id");

CREATE UNIQUE INDEX IF NOT EXISTS "secretary_class_assignments_school_id_class_id_key"
  ON "secretary_class_assignments"("school_id", "class_id");

CREATE INDEX IF NOT EXISTS "secretary_class_assignments_school_id_staff_id_idx"
  ON "secretary_class_assignments"("school_id", "staff_id");

DO $$ BEGIN
  ALTER TABLE "secretary_class_assignments"
    ADD CONSTRAINT "secretary_class_assignments_school_id_fkey"
    FOREIGN KEY ("school_id") REFERENCES "schools"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "secretary_class_assignments"
    ADD CONSTRAINT "secretary_class_assignments_staff_id_fkey"
    FOREIGN KEY ("staff_id") REFERENCES "staff_profiles"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "secretary_class_assignments"
    ADD CONSTRAINT "secretary_class_assignments_class_id_fkey"
    FOREIGN KEY ("class_id") REFERENCES "school_classes"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- 7. Create audit_logs table
CREATE TABLE IF NOT EXISTS "audit_logs" (
  "id" TEXT NOT NULL,
  "school_id" TEXT,
  "actor_user_id" TEXT NOT NULL,
  "actor_role" "RoleCode" NOT NULL,
  "action" TEXT NOT NULL,
  "entity_type" TEXT NOT NULL,
  "entity_id" TEXT,
  "class_id" TEXT,
  "section_id" TEXT,
  "description" TEXT NOT NULL,
  "metadata" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "audit_logs_school_id_created_at_idx"
  ON "audit_logs"("school_id", "created_at");

CREATE INDEX IF NOT EXISTS "audit_logs_school_id_actor_user_id_created_at_idx"
  ON "audit_logs"("school_id", "actor_user_id", "created_at");

CREATE INDEX IF NOT EXISTS "audit_logs_school_id_entity_type_created_at_idx"
  ON "audit_logs"("school_id", "entity_type", "created_at");

CREATE INDEX IF NOT EXISTS "audit_logs_school_id_class_id_idx"
  ON "audit_logs"("school_id", "class_id");

DO $$ BEGIN
  ALTER TABLE "audit_logs"
    ADD CONSTRAINT "audit_logs_school_id_fkey"
    FOREIGN KEY ("school_id") REFERENCES "schools"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "audit_logs"
    ADD CONSTRAINT "audit_logs_actor_user_id_fkey"
    FOREIGN KEY ("actor_user_id") REFERENCES "users"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "audit_logs"
    ADD CONSTRAINT "audit_logs_class_id_fkey"
    FOREIGN KEY ("class_id") REFERENCES "school_classes"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;
