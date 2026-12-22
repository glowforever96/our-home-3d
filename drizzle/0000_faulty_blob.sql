CREATE TABLE "layouts" (
	"id" text PRIMARY KEY NOT NULL,
	"items" jsonb NOT NULL,
	"rev" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
