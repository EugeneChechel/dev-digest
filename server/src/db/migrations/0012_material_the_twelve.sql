CREATE TABLE "repo_facts" (
	"repo_id" uuid PRIMARY KEY NOT NULL,
	"facts" jsonb NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "onboarding" ALTER COLUMN "json" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "onboarding" ADD COLUMN "generation_state" text DEFAULT 'idle' NOT NULL;--> statement-breakpoint
ALTER TABLE "onboarding" ADD COLUMN "generation_id" uuid;--> statement-breakpoint
ALTER TABLE "onboarding" ADD COLUMN "generation_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "onboarding" ADD COLUMN "generation_reasons" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "repo_facts" ADD CONSTRAINT "repo_facts_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;