DROP INDEX "subscriptions_user_idx";--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "gst_rate_bp" integer DEFAULT 1800 NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "seller" jsonb;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "kind" text DEFAULT 'checkout' NOT NULL;--> statement-breakpoint
ALTER TABLE "refunds" ADD COLUMN "decider_id" text;--> statement-breakpoint
ALTER TABLE "refunds" ADD COLUMN "provider_refund_id" text;--> statement-breakpoint
ALTER TABLE "refunds" ADD COLUMN "gateway_status" text;--> statement-breakpoint
CREATE INDEX "orders_pending_expiry_idx" ON "orders" USING btree ("expires_at") WHERE "orders"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "payments_provider_order_idx" ON "payments" USING btree ("provider_order_id");--> statement-breakpoint
CREATE INDEX "refunds_order_idx" ON "refunds" USING btree ("order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "subscriptions_one_per_user_idx" ON "subscriptions" USING btree ("user_id");--> statement-breakpoint
-- Recurring commerce work, so every environment has it, not only seeded ones: reconcile and expire pending orders, and membership renewals and expiry.
INSERT INTO schedules (name, kind, every_seconds) VALUES ('pending-orders', 'orders.expire', 120), ('membership-renewals', 'memberships.renew', 3600) ON CONFLICT (name) DO NOTHING;
