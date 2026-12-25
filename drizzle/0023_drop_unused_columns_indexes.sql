DROP INDEX "place_reactions_user_updated_at_idx";--> statement-breakpoint
DROP INDEX "place_reactions_visitor_updated_at_idx";--> statement-breakpoint
DROP INDEX "places_status_updated_at_idx";--> statement-breakpoint
DROP INDEX "places_status_primary_category_idx";--> statement-breakpoint
DROP INDEX "price_items_place_representative_idx";--> statement-breakpoint
DROP INDEX "public_write_rate_limits_actor_updated_idx";--> statement-breakpoint
DROP INDEX "users_role_idx";--> statement-breakpoint
DROP INDEX "visit_activity_date_group_idx";--> statement-breakpoint
DROP INDEX "visit_activity_date_source_idx";--> statement-breakpoint
DROP INDEX "visit_activity_visitor_date_idx";--> statement-breakpoint
ALTER TABLE "auth_accounts" DROP COLUMN "access_token";--> statement-breakpoint
ALTER TABLE "auth_accounts" DROP COLUMN "refresh_token";--> statement-breakpoint
ALTER TABLE "auth_accounts" DROP COLUMN "expires_at";--> statement-breakpoint
ALTER TABLE "auth_accounts" DROP COLUMN "token_type";--> statement-breakpoint
ALTER TABLE "auth_accounts" DROP COLUMN "scope";--> statement-breakpoint
ALTER TABLE "categories" DROP COLUMN "is_active";--> statement-breakpoint
ALTER TABLE "places" DROP COLUMN "lot_address";--> statement-breakpoint
ALTER TABLE "places" DROP COLUMN "source_import_batch";--> statement-breakpoint
ALTER TABLE "price_items" DROP COLUMN "source_import_batch";--> statement-breakpoint
ALTER TABLE "price_reports" DROP COLUMN "source_import_batch";