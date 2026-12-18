ALTER TABLE "agent_runs" ADD COLUMN "multi_agent_run_id" uuid;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "agent_name" text;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "position" integer;--> statement-breakpoint
ALTER TABLE "multi_agent_runs" ADD COLUMN "head_sha" text NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_multi_agent_run_id_multi_agent_runs_id_fk" FOREIGN KEY ("multi_agent_run_id") REFERENCES "public"."multi_agent_runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_runs_multi_agent_run_position_idx" ON "agent_runs" USING btree ("multi_agent_run_id","position");--> statement-breakpoint
CREATE INDEX "agent_runs_agent_ran_at_idx" ON "agent_runs" USING btree ("agent_id","ran_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "multi_agent_runs_pr_ran_at_idx" ON "multi_agent_runs" USING btree ("pr_id","ran_at" DESC NULLS LAST);