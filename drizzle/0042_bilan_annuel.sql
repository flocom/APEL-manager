CREATE TABLE "annual_reviews" (
	"school_year" text PRIMARY KEY NOT NULL,
	"content" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"frozen_data" jsonb,
	"frozen_at" timestamp with time zone,
	"version" integer DEFAULT 0 NOT NULL,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "annual_reviews_school_year_check" CHECK ("annual_reviews"."school_year" ~ '^[0-9]{4}-[0-9]{4}$'),
	CONSTRAINT "annual_reviews_frozen_check" CHECK (("annual_reviews"."frozen_data" is null) = ("annual_reviews"."frozen_at" is null))
);
--> statement-breakpoint
ALTER TABLE "annual_reviews" ADD CONSTRAINT "annual_reviews_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;