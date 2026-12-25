import type { TeamProfile } from "./team-access";
import { pgTable, text, serial, bigserial, integer, boolean, timestamp, decimal, varchar, jsonb, index, date, uniqueIndex, check, bigint, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { relations } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import type { CartLine, PublicService, StorefrontQuote, WeightReference } from "./storefront";
import { DEFAULT_BRANDING, type StorefrontBranding } from "./storefront-branding";

export * from "./models/auth";
import { users, sessions } from "./models/auth";

export const customers = pgTable("customers", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  phone: varchar("phone", { length: 20 }).notNull(),
  email: text("email"),
  address: text("address").notNull(),
  notes: text("notes"),
  starchLevel: text("starch_level"),
  detergentType: text("detergent_type"),
  defaultDiscountPct: decimal("default_discount_pct", { precision: 5, scale: 2 }).default("0"),
  totalDeliveries: integer("total_deliveries").default(0).notNull(),
  onTimeDeliveries: integer("on_time_deliveries").default(0).notNull(),
  lateDeliveries: integer("late_deliveries").default(0).notNull(),
  lastVisitAt: timestamp("last_visit_at"),
  avgDaysBetweenVisits: decimal("avg_days_between_visits", { precision: 10, scale: 2 }),
  visitCount: integer("visit_count").default(0).notNull(),
  expectedNextVisitDate: timestamp("expected_next_visit_date"),
  segment: varchar("segment", { length: 50 }),
  churnRiskScore: integer("churn_risk_score"),
  totalRevenue: decimal("total_revenue", { precision: 12, scale: 2 }).default("0").notNull(),
  loyaltyPoints: integer("loyalty_points").default(0).notNull(),
  loyaltyTier: varchar("loyalty_tier", { length: 20 }).default("bronze").notNull(),
  referredByCustomerId: integer("referred_by_customer_id"),
  avgDepositHour: decimal("avg_deposit_hour", { precision: 5, scale: 2 }),
  siteId: integer("site_id"),
  creditBalance: decimal("credit_balance", { precision: 18, scale: 6 }).default("0").notNull(),
  totalCreditAdded: decimal("total_credit_added", { precision: 18, scale: 6 }).default("0").notNull(),
  totalCreditUsed: decimal("total_credit_used", { precision: 18, scale: 6 }).default("0").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_clients_last_visit").on(table.lastVisitAt),
  index("idx_customers_positive_credit")
    .on(table.creditBalance)
    .where(sql`${table.creditBalance} > 0`),
]);

export const services = pgTable("services", {
  id: serial("id").primaryKey(),
  siteId: integer("site_id"),
  name: text("name").notNull(),
  description: text("description"),
  unit: text("unit").notNull(),
  price: decimal("price", { precision: 16, scale: 6 }).notNull(),
  category: text("category").notNull(),
  imageUrl: text("image_url"),
  active: boolean("active").default(true),
  minimumCharge: decimal("minimum_charge", { precision: 16, scale: 6 }),
  estimatedDuration: integer("estimated_duration"),
  durationUnit: text("duration_unit"),
  expressAvailable: boolean("express_available").default(false),
  expressSurcharge: decimal("express_surcharge", { precision: 5, scale: 2 }),
  turnaroundDays: decimal("turnaround_days", { precision: 4, scale: 1 }).default("1"),
});

export const siteTransportRates = pgTable("site_transport_rates", {
  siteId: integer("site_id").primaryKey().references(() => sites.id, { onDelete: "cascade" }),
  revision: integer("revision").notNull().default(1),
  config: jsonb("config").$type<import("./order-intake").TransportConfig>().notNull(),
});

export const orders = pgTable("orders", {
  intake: jsonb("intake").$type<import("./order-intake").IntakeSnapshot>(),
  id: serial("id").primaryKey(),
  orderReference: varchar("order_reference", { length: 32 }),
  customerId: integer("customer_id").notNull().references(() => customers.id),
  createdByEmployeeId: integer("created_by_employee_id"),
  status: text("status").notNull().default("received"),
  requiresGarmentVerification: boolean("requires_garment_verification").notNull().default(false),
  totalAmount: decimal("total_amount", { precision: 18, scale: 6 }).notNull().default("0"),
  paymentStatus: text("payment_status").notNull().default("unpaid"),
  entryDate: timestamp("entry_date").defaultNow(),
  pickupDate: timestamp("pickup_date"),
  readyAt: timestamp("ready_at"),
  deliveredAt: timestamp("delivered_at"),
  cancelledAt: timestamp("cancelled_at"),
  discount: decimal("discount", { precision: 18, scale: 6 }).default("0"),
  discountPct: decimal("discount_pct", { precision: 5, scale: 2 }).default("0"),
  discountAmount: decimal("discount_amount", { precision: 18, scale: 6 }).default("0"),
  originalPrice: decimal("original_price", { precision: 18, scale: 6 }),
  pickupCost: decimal("pickup_cost", { precision: 18, scale: 6 }).default("0"),
  cancellationReason: text("cancellation_reason"),
  cancellationRequestedBy: varchar("cancellation_requested_by"),
  cancellationRequestedAt: timestamp("cancellation_requested_at"),
  cancellationReviewedBy: varchar("cancellation_reviewed_by"),
  cancellationReviewedAt: timestamp("cancellation_reviewed_at"),
  cancellationRejectionNote: text("cancellation_rejection_note"),
  correctedFromOrderId: integer("corrected_from_order_id"),
  correctionReason: text("correction_reason"),
  siteId: integer("site_id"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("idx_orders_site_status_ready")
    .on(table.siteId, table.status, table.readyAt)
    .where(sql`${table.status} = 'ready'`),
  uniqueIndex("idx_orders_reference_unique").on(table.orderReference),
  index("idx_orders_created_at").on(table.createdAt),
  index("idx_orders_delivered_at").on(table.deliveredAt),
  index("idx_orders_corrected_from").on(table.correctedFromOrderId),
]);

export const orderDrafts = pgTable("order_drafts", {
  id: serial("id").primaryKey(),
  siteId: integer("site_id").notNull(),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  currentStep: integer("current_step").notNull().default(1),
  payload: jsonb("payload").notNull().default({}),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("idx_order_drafts_user_site_updated").on(table.userId, table.siteId, table.updatedAt),
]);

export const orderItems = pgTable("order_items", {
  id: serial("id").primaryKey(),
  orderId: integer("order_id").notNull().references(() => orders.id),
  serviceId: integer("service_id").notNull().references(() => services.id),
  quantity: decimal("quantity", { precision: 16, scale: 6 }).notNull(),
  priceAtOrder: decimal("price_at_order", { precision: 16, scale: 6 }).notNull(),
});

export const orderStatusHistory = pgTable("order_status_history", {
  id: serial("id").primaryKey(),
  orderId: integer("order_id").notNull().references(() => orders.id),
  status: text("status").notNull(),
  changedAt: timestamp("changed_at").defaultNow(),
  changedBy: varchar("changed_by"),
  notes: text("notes"),
});

export const orderCorrections = pgTable("order_corrections", {
  id: serial("id").primaryKey(),
  orderId: integer("order_id").notNull().references(() => orders.id),
  siteId: integer("site_id").notNull(),
  reason: text("reason").notNull(),
  beforeSnapshot: jsonb("before_snapshot").notNull(),
  afterSnapshot: jsonb("after_snapshot").notNull(),
  changedBy: varchar("changed_by"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_order_corrections_order_created").on(table.orderId, table.createdAt),
  index("idx_order_corrections_site").on(table.siteId),
]);

export const payments = pgTable("payments", {
  id: serial("id").primaryKey(),
  orderId: integer("order_id").notNull().references(() => orders.id),
  collectedByEmployeeId: integer("collected_by_employee_id"),
  amount: decimal("amount", { precision: 18, scale: 6 }).notNull(),
  method: varchar("method", { length: 50 }).notNull(),
  reference: varchar("reference", { length: 255 }),
  date: timestamp("date").defaultNow(),
  isAdvance: boolean("is_advance").default(false),
  idempotencyKey: varchar("idempotency_key", { length: 100 }),
}, (table) => [
  uniqueIndex("idx_payments_idempotency_key")
    .on(table.idempotencyKey)
    .where(sql`${table.idempotencyKey} IS NOT NULL`),
]);

export const garmentItems = pgTable("garment_items", {
  id: serial("id").primaryKey(),
  orderId: integer("order_id").notNull().references(() => orders.id),
  itemName: text("item_name").notNull(),
  color: varchar("color", { length: 40 }),
  textileReserve: text("textile_reserve"),
  quantity: integer("quantity").notNull().default(1),
  qualityCheckedQuantity: integer("quality_checked_quantity").notNull().default(0),
  handedOverQuantity: integer("handed_over_quantity").notNull().default(0),
  qualityCheckedAt: timestamp("quality_checked_at"),
  qualityCheckedBy: varchar("quality_checked_by"),
  handedOverAt: timestamp("handed_over_at"),
  handedOverBy: varchar("handed_over_by"),
  returnedForTreatment: boolean("returned_for_treatment").default(false),
  returnStage: text("return_stage"),
  returnNotes: text("return_notes"),
  returnedAt: timestamp("returned_at"),
  resolvedAt: timestamp("resolved_at"),
});

export const expenditures = pgTable("expenditures", {
  id: serial("id").primaryKey(),
  category: text("category").notNull(),
  amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
  description: text("description").notNull(),
  date: timestamp("date").defaultNow(),
  siteId: integer("site_id"),
});

export const machines = pgTable("machines", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id").notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  type: varchar("type", { length: 50 }).notNull().default("washer"),
  brand: varchar("brand", { length: 100 }),
  model: varchar("model", { length: 100 }),
  capacityKg: decimal("capacity_kg", { precision: 8, scale: 2 }).notNull(),
  purchaseDate: timestamp("purchase_date"),
  status: varchar("status", { length: 50 }).notNull().default("active"),
  cycleCount: integer("cycle_count").notNull().default(0),
  totalKgProcessed: decimal("total_kg_processed", { precision: 10, scale: 2 }).notNull().default("0"),
  utilizationRate: decimal("utilization_rate", { precision: 5, scale: 2 }).notNull().default("0"),
  lastMaintenanceDate: timestamp("last_maintenance_date"),
  maintenanceIntervalDays: integer("maintenance_interval_days"),
  maintenanceIntervalHours: decimal("maintenance_interval_hours", { precision: 10, scale: 2 }),
  maintenanceCost: decimal("maintenance_cost", { precision: 10, scale: 2 }).default("0"),
  siteId: integer("site_id"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const employees = pgTable("employees", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id").notNull(),
  authUserId: varchar("auth_user_id"),
  employeeCode: varchar("employee_code", { length: 100 }),
  name: varchar("name", { length: 255 }).notNull(),
  photoUrl: text("photo_url"),
  role: varchar("role", { length: 100 }).notNull(),
  position: varchar("position", { length: 100 }),
  phone: varchar("phone", { length: 50 }),
  email: varchar("email", { length: 255 }),
  salary: decimal("salary", { precision: 10, scale: 2 }),
  dateHired: timestamp("date_hired"),
  status: varchar("status", { length: 20 }).notNull().default("active"),
  kgProcessed: decimal("kg_processed", { precision: 10, scale: 2 }).notNull().default("0"),
  ordersHandled: integer("orders_handled").notNull().default(0),
  productivityScore: decimal("productivity_score", { precision: 5, scale: 2 }).notNull().default("0"),
  siteId: integer("site_id"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const employeeActivities = pgTable("employee_activities", {
  id: serial("id").primaryKey(),
  employeeId: integer("employee_id").notNull().references(() => employees.id),
  actorUserId: varchar("actor_user_id"),
  siteId: integer("site_id").notNull(),
  actionDate: timestamp("action_date").defaultNow(),
  actionType: varchar("action_type", { length: 60 }).notNull(),
  orderId: integer("order_id").references(() => orders.id),
  amount: decimal("amount", { precision: 10, scale: 2 }),
  weightKg: decimal("weight_kg", { precision: 10, scale: 2 }),
  metadata: jsonb("metadata").notNull().default({}),
  createdAt: timestamp("created_at").defaultNow(),
});

export const employeeAttendance = pgTable("employee_attendance", {
  id: serial("id").primaryKey(),
  employeeId: integer("employee_id").notNull().references(() => employees.id),
  siteId: integer("site_id").notNull(),
  workDate: timestamp("work_date").defaultNow(),
  checkInAt: timestamp("check_in_at"),
  checkOutAt: timestamp("check_out_at"),
  status: varchar("status", { length: 30 }).notNull().default("present"),
  correctedBy: varchar("corrected_by"),
  correctionReason: text("correction_reason"),
  updatedAt: timestamp("updated_at").defaultNow(),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => ({
  siteWorkDateIdx: index("employee_attendance_site_work_date_idx").on(table.siteId, table.workDate),
}));

export const machineUsage = pgTable("machine_usage", {
  id: serial("id").primaryKey(),
  machineId: integer("machine_id").notNull().references(() => machines.id),
  orderId: integer("order_id").references(() => orders.id),
  siteId: integer("site_id").notNull(),
  usageDate: timestamp("usage_date").defaultNow(),
  weightProcessed: decimal("weight_processed", { precision: 10, scale: 2 }).default("0"),
  cycleDurationMinutes: integer("cycle_duration_minutes").default(0),
  createdAt: timestamp("created_at").defaultNow(),
});

export const productionCycles = pgTable("production_cycles", {
  id: serial("id").primaryKey(),
  machineId: integer("machine_id").notNull().references(() => machines.id),
  siteId: integer("site_id").notNull(),
  stage: varchar("stage", { length: 20 }).notNull(),
  status: varchar("status", { length: 20 }).notNull().default("preparing"),
  capacityKg: decimal("capacity_kg", { precision: 10, scale: 2 }).notNull(),
  totalWeightKg: decimal("total_weight_kg", { precision: 10, scale: 2 }).notNull().default("0"),
  plannedDurationMinutes: integer("planned_duration_minutes").notNull().default(0),
  actualDurationMinutes: integer("actual_duration_minutes"),
  startedBy: varchar("started_by"),
  startedAt: timestamp("started_at"),
  completedAt: timestamp("completed_at"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  uniqueIndex("idx_one_active_cycle_per_machine").on(table.machineId).where(sql`${table.status} IN ('preparing','running')`),
  index("idx_production_cycles_site_status").on(table.siteId, table.status),
  index("idx_production_cycles_machine_status").on(table.machineId, table.status),
]);

export const productionCycleOrders = pgTable("production_cycle_orders", {
  id: serial("id").primaryKey(),
  cycleId: integer("cycle_id").notNull().references(() => productionCycles.id, { onDelete: "cascade" }),
  orderId: integer("order_id").notNull().references(() => orders.id),
  weightKg: decimal("weight_kg", { precision: 10, scale: 2 }).notNull(),
  addedAt: timestamp("added_at").defaultNow(),
}, (table) => [
  uniqueIndex("idx_production_cycle_order_unique").on(table.cycleId, table.orderId),
  index("idx_production_cycle_orders_order").on(table.orderId),
]);

export const inventoryProducts = pgTable("inventory_products", {
  category: varchar("category", { length: 80 }),
  id: serial("id").primaryKey(),
  organisationId: integer("organisation_id").notNull().references(() => organisations.id, { onDelete: "cascade" }),
  siteId: integer("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 255 }).notNull(),
  unit: varchar("unit", { length: 20 }).notNull().default("ml"),
  currentQuantity: decimal("current_quantity", { precision: 14, scale: 6 }).notNull().default("0"),
  reorderLevel: decimal("reorder_level", { precision: 14, scale: 6 }).notNull().default("0"),
  unitCost: decimal("unit_cost", { precision: 14, scale: 6 }).notNull().default("0"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const inventoryMovements = pgTable("inventory_movements", {
  stockUnit: varchar("stock_unit", { length: 20 }),
  inputUnit: varchar("input_unit", { length: 20 }),
  inputQuantity: decimal("input_quantity", { precision: 14, scale: 6 }),
  isLoss: boolean("is_loss").notNull().default(false),
  id: serial("id").primaryKey(),
  productId: integer("product_id").notNull().references(() => inventoryProducts.id),
  organisationId: integer("organisation_id").notNull().references(() => organisations.id, { onDelete: "cascade" }),
  siteId: integer("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
  productionCycleId: integer("production_cycle_id").references(() => productionCycles.id, { onDelete: "set null" }),
  movementType: varchar("movement_type", { length: 20 }).notNull(),
  quantity: decimal("quantity", { precision: 14, scale: 6 }).notNull(),
  unitCost: decimal("unit_cost", { precision: 14, scale: 6 }).notNull().default("0"),
  notes: text("notes"),
  createdByUserId: varchar("created_by_user_id").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// The original movement keeps its signed quantity, historical cost, author, site and date.
export const inventoryUnitCorrections = pgTable("inventory_unit_corrections", {
  movementId: integer("movement_id").primaryKey().references(() => inventoryMovements.id, { onDelete: "cascade" }),
  inputUnit: varchar("input_unit", { length: 20 }).notNull(),
  stockUnit: varchar("stock_unit", { length: 20 }).notNull(),
  correctedQuantity: decimal("corrected_quantity", { precision: 14, scale: 6 }).notNull(),
  stockBefore: decimal("stock_before", { precision: 14, scale: 6 }).notNull(),
  stockAfter: decimal("stock_after", { precision: 14, scale: 6 }).notNull(),
  applyDelta: boolean("apply_delta").notNull(),
  reason: text("reason").notNull(),
  approvedBy: varchar("approved_by").notNull(),
  approverName: text("approver_name").notNull(),
  approvedAt: timestamp("approved_at", { withTimezone: true }).notNull().defaultNow(),
}, (c) => [
  check("inventory_correction_valid", sql`${c.correctedQuantity} <> 0 AND ${c.stockBefore} >= 0 AND ${c.stockAfter} >= 0
    AND (${c.applyDelta} OR ${c.stockBefore} = ${c.stockAfter}) AND length(trim(${c.reason})) BETWEEN 8 AND 1000`),
]);

export const plans = pgTable("plans", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 100 }).notNull(),
  slug: varchar("slug", { length: 50 }).notNull().unique(),
  price: decimal("price", { precision: 10, scale: 2 }).notNull(),
  maxOrders: integer("max_orders"),
  maxUsers: integer("max_users"),
  features: jsonb("features").notNull().default([]),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
});

export const subscriptions = pgTable("subscriptions", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id").notNull(),
  planId: integer("plan_id").notNull().references(() => plans.id),
  status: varchar("status", { length: 50 }).notNull().default("active"),
  startDate: timestamp("start_date").defaultNow(),
  endDate: timestamp("end_date"),
  ordersUsed: integer("orders_used").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow(),
});

export const subscriptionPayments = pgTable("subscription_payments", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id").notNull(),
  planId: integer("plan_id").notNull().references(() => plans.id),
  subscriptionId: integer("subscription_id").references(() => subscriptions.id),
  amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
  method: varchar("method", { length: 50 }).notNull(),
  status: varchar("status", { length: 50 }).notNull().default("completed"),
  createdAt: timestamp("created_at").defaultNow(),
});

// Business Settings (Prompt A)
export const businessSettings = pgTable("business_settings", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id").notNull().unique(),
  businessName: varchar("business_name", { length: 255 }).notNull().default("My Laundry"),
  companyRegistrationNumber: varchar("company_registration_number", { length: 100 }).default(""),
  tagline: varchar("tagline", { length: 255 }).default(""),
  logoBase64: text("logo_base64"),
  receiptQrCodeBase64: text("receipt_qr_code_base64"),
  receiptQrCodeTarget: varchar("receipt_qr_code_target", { length: 1000 }).default(""),
  receiptQrCodeLabel: varchar("receipt_qr_code_label", { length: 160 }).default(""),
  address: varchar("address", { length: 500 }).default(""),
  city: varchar("city", { length: 100 }).default(""),
  country: varchar("country", { length: 100 }).default(""),
  phone: varchar("phone", { length: 50 }).default(""),
  phone2: varchar("phone2", { length: 50 }).default(""),
  email: varchar("email", { length: 255 }).default(""),
  website: varchar("website", { length: 255 }).default(""),
  whatsappAppPreference: varchar("whatsapp_app_preference", { length: 20 }).notNull().default("ask"),
  receiptHeaderColor: varchar("receipt_header_color", { length: 7 }).notNull().default("#1e3a5f"),
  receiptLanguage: varchar("receipt_language", { length: 5 }).notNull().default("en"),
  showLogo: boolean("show_logo").notNull().default(true),
  showPickupDate: boolean("show_pickup_date").notNull().default(true),
  showGarmentList: boolean("show_garment_list").notNull().default(true),
  showPaymentHistory: boolean("show_payment_history").notNull().default(true),
  showTerms: boolean("show_terms").notNull().default(true),
  termsOfService: text("terms_of_service"),
  receiptFooterNote: varchar("receipt_footer_note", { length: 500 }).default(""),
  loyaltyProgramEnabled: boolean("loyalty_program_enabled").notNull().default(false),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Multi-site tables (Prompt B)
export const organisations = pgTable("organisations", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  ownerId: varchar("owner_id").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  uniqueIndex("organisations_owner_id_unique").on(table.ownerId),
]);

export const pawapaySandboxCheckouts = pgTable("pawapay_sandbox_checkouts", {
  checkoutId: uuid("checkout_id").primaryKey(),
  organisationId: integer("organisation_id").notNull().references(() => organisations.id),
  createdByUserId: varchar("created_by_user_id").notNull().references(() => users.id),
  amountXaf: decimal("amount_xaf", { precision: 10, scale: 2 }).notNull(),
  status: varchar("status", { length: 30 }).notNull().default("CREATED"),
  checkoutCode: varchar("checkout_code", { length: 100 }),
  redirectUrl: text("redirect_url"),
  providerStatus: varchar("provider_status", { length: 30 }),
  callbackReceivedAt: timestamp("callback_received_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  planId: integer("plan_id").references(() => plans.id),
}, (table) => [
  check("pawapay_sandbox_checkouts_amount_xaf_check", sql`${table.amountXaf} > 0`),
  index("idx_pawapay_sandbox_checkouts_organisation_created")
    .on(table.organisationId, table.createdAt.desc()),
]);

export const platformAdmins = pgTable("platform_admins", {
  userId: varchar("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  grantedBy: varchar("granted_by").references(() => users.id, { onDelete: "set null" }),
  isActive: boolean("is_active").notNull().default(true),
  grantedAt: timestamp("granted_at").notNull().defaultNow(),
  revokedAt: timestamp("revoked_at"),
  mfaSecretCiphertext: text("mfa_secret_ciphertext"),
  mfaSecretIv: varchar("mfa_secret_iv", { length: 32 }),
  mfaSecretTag: varchar("mfa_secret_tag", { length: 32 }),
  mfaEnabledAt: timestamp("mfa_enabled_at", { withTimezone: true }),
  lastTotpStep: bigint("last_totp_step", { mode: "number" }),
});

export const platformAdminAuditEvents = pgTable("platform_admin_audit_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  userId: varchar("user_id").references(() => users.id, { onDelete: "set null" }),
  action: varchar("action", { length: 100 }).notNull(),
  outcome: varchar("outcome", { length: 30 }).notNull(),
  requestId: varchar("request_id", { length: 120 }),
  ipHash: varchar("ip_hash", { length: 64 }).notNull(),
  userAgent: varchar("user_agent", { length: 500 }),
  metadata: jsonb("metadata").notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("idx_platform_admin_audit_user_created").on(table.userId, table.createdAt),
  index("idx_platform_admin_audit_action_created").on(table.action, table.createdAt),
]);

// Platform-only relationship history. No tenant/customer data is rewritten by this workflow.
export const platformContactCases = pgTable("platform_contact_cases", {
  organisationId: integer("organisation_id").primaryKey().references(() => organisations.id),
  version: integer("version").notNull().default(0),
  status: text("status").notNull().default("open"),
  nextAction: text("next_action").notNull().default(""),
  nextActionDate: date("next_action_date"),
  message: jsonb("message"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [
  check("platform_contact_version", sql`${table.version} >= 0`),
  check("platform_contact_status", sql`${table.status} IN ('open','in_progress','paused','closed','do_not_contact')`),
  check("platform_contact_action_length", sql`char_length(${table.nextAction}) <= 300`),
  check("platform_contact_action_pair", sql`(${table.nextAction} = '') = (${table.nextActionDate} IS NULL)`),
  check("platform_contact_closed", sql`${table.status} NOT IN ('closed','do_not_contact') OR ${table.nextActionDate} IS NULL`),
  index("platform_contact_due").on(table.nextActionDate).where(sql`${table.status} IN ('open','in_progress')`),
]);
export const platformContactEvents = pgTable("platform_contact_events", {
  id: uuid("id").primaryKey(),
  organisationId: integer("organisation_id").notNull().references(() => organisations.id),
  actorUserId: varchar("actor_user_id").notNull(),
  actorName: text("actor_name").notNull(),
  action: text("action").notNull(),
  data: jsonb("data").notNull(),
  resultingVersion: integer("resulting_version").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [
  check("platform_contact_event_action", sql`${table.action} IN ('contact','plan','save_message','approve_message','cancel_message','delivery')`),
  index("platform_contact_history").on(table.organisationId, table.createdAt.desc(), table.id),
]);

export const platformContactDeliveries = pgTable("platform_contact_deliveries", {
  id: uuid("id").primaryKey(),
  organisationId: integer("organisation_id").notNull().references(() => organisations.id),
  approvalId: uuid("approval_id").notNull().unique(),
  actorUserId: varchar("actor_user_id").notNull(),
  actorName: text("actor_name").notNull(),
  recipient: text("recipient").notNull(),
  message: jsonb("message").notNull(),
  status: text("status").notNull(),
  providerId: text("provider_id").unique(),
  errorCode: text("error_code"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [
  check("platform_contact_deliveries_status_check", sql`${table.status} IN ('dispatching','accepted','sent','delivered','read','failed','unknown')`),
  index("platform_contact_deliveries_org").on(table.organisationId, table.createdAt.desc()),
]);

export const sites = pgTable("sites", {
  id: serial("id").primaryKey(),
  organisationId: integer("organisation_id").notNull().references(() => organisations.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 255 }).notNull(),
  address: varchar("address", { length: 500 }).default(""),
  city: varchar("city", { length: 100 }).default(""),
  phone: varchar("phone", { length: 50 }).default(""),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
});

export const garmentReturnCases = pgTable("garment_return_cases", {
  id: serial("id").primaryKey(),
  organisationId: integer("organisation_id").notNull().references(() => organisations.id, { onDelete: "cascade" }),
  siteId: integer("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
  orderId: integer("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
  garmentItemId: integer("garment_item_id").notNull().references(() => garmentItems.id, { onDelete: "cascade" }),
  status: varchar("status", { length: 30 }).notNull().default("pending_review"),
  complaintReason: varchar("complaint_reason", { length: 50 }).notNull(),
  customerComment: text("customer_comment").notNull(),
  decision: varchar("decision", { length: 50 }),
  assignedStage: varchar("assigned_stage", { length: 50 }),
  decisionNotes: text("decision_notes"),
  severity: varchar("severity", { length: 20 }).notNull().default("medium"),
  rootCause: varchar("root_cause", { length: 50 }),
  responsibility: varchar("responsibility", { length: 30 }),
  estimatedCost: decimal("estimated_cost", { precision: 14, scale: 6 }).notNull().default("0"),
  correctiveAction: text("corrective_action"),
  correctiveActionDueAt: timestamp("corrective_action_due_at"),
  correctiveActionCompletedAt: timestamp("corrective_action_completed_at"),
  receivedByUserId: varchar("received_by_user_id").notNull(),
  decidedByUserId: varchar("decided_by_user_id"),
  resolvedByUserId: varchar("resolved_by_user_id"),
  returnedAt: timestamp("returned_at").notNull().defaultNow(),
  decidedAt: timestamp("decided_at"),
  resolvedAt: timestamp("resolved_at"),
  legacySourceKey: varchar("legacy_source_key", { length: 100 }).unique(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => [
  index("idx_garment_return_org_site_status").on(table.organisationId, table.siteId, table.status),
  index("idx_garment_return_order").on(table.orderId),
  uniqueIndex("idx_garment_return_active_case")
    .on(table.organisationId, table.garmentItemId)
    .where(sql`${table.status} NOT IN ('rejected', 'resolved')`),
]);

export const garmentReturnEvents = pgTable("garment_return_events", {
  id: serial("id").primaryKey(),
  returnCaseId: integer("return_case_id").notNull().references(() => garmentReturnCases.id, { onDelete: "cascade" }),
  organisationId: integer("organisation_id").notNull().references(() => organisations.id, { onDelete: "cascade" }),
  siteId: integer("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
  eventType: varchar("event_type", { length: 50 }).notNull(),
  fromStatus: varchar("from_status", { length: 30 }),
  toStatus: varchar("to_status", { length: 30 }).notNull(),
  notes: text("notes"),
  actorUserId: varchar("actor_user_id").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => [
  index("idx_garment_return_events_case").on(table.returnCaseId, table.createdAt),
  index("idx_garment_return_events_scope").on(table.organisationId, table.siteId),
]);

export const garmentReturnAttachments = pgTable("garment_return_attachments", {
  id: serial("id").primaryKey(),
  returnCaseId: integer("return_case_id").notNull().references(() => garmentReturnCases.id, { onDelete: "cascade" }),
  organisationId: integer("organisation_id").notNull().references(() => organisations.id, { onDelete: "cascade" }),
  siteId: integer("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
  mimeType: varchar("mime_type", { length: 50 }).notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  dataUrl: text("data_url").notNull(),
  addedByUserId: varchar("added_by_user_id").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => [
  index("idx_garment_return_attachments_case").on(table.returnCaseId),
]);

export const dailySiteReports = pgTable("daily_site_reports", {
  id: serial("id").primaryKey(),
  organisationId: integer("organisation_id").notNull().references(() => organisations.id, { onDelete: "cascade" }),
  siteId: integer("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
  reportDate: date("report_date").notNull(),
  version: integer("version").notNull().default(1),
  status: varchar("status", { length: 20 }).notNull().default("draft"),
  metricsSnapshot: jsonb("metrics_snapshot").notNull().default({}),
  summary: text("summary").notNull().default(""),
  difficulties: text("difficulties").notNull().default(""),
  needs: text("needs").notNull().default(""),
  handover: text("handover").notNull().default(""),
  authorUserId: varchar("author_user_id").notNull(),
  submittedAt: timestamp("submitted_at"),
  acknowledgedByUserId: varchar("acknowledged_by_user_id"),
  acknowledgedAt: timestamp("acknowledged_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => [
  uniqueIndex("idx_daily_site_report_version").on(table.siteId, table.reportDate, table.version),
  index("idx_daily_site_report_scope_date").on(table.organisationId, table.siteId, table.reportDate),
  index("idx_daily_site_report_status").on(table.organisationId, table.status),
]);

export const dailySiteReportComments = pgTable("daily_site_report_comments", {
  id: serial("id").primaryKey(),
  reportId: integer("report_id").notNull().references(() => dailySiteReports.id, { onDelete: "cascade" }),
  organisationId: integer("organisation_id").notNull().references(() => organisations.id, { onDelete: "cascade" }),
  siteId: integer("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
  authorUserId: varchar("author_user_id").notNull(),
  comment: text("comment").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => [
  index("idx_daily_site_report_comments_report").on(table.reportId, table.createdAt),
  index("idx_daily_site_report_comments_scope").on(table.organisationId, table.siteId),
]);

export const creditTransactions = pgTable("credit_transactions", {
  id: serial("id").primaryKey(),
  organisationId: integer("organisation_id").notNull().references(() => organisations.id),
  siteId: integer("site_id").notNull().references(() => sites.id),
  customerId: integer("customer_id").notNull().references(() => customers.id),
  orderId: integer("order_id").references(() => orders.id),
  paymentId: integer("payment_id").references(() => payments.id),
  type: varchar("type", { length: 10 }).notNull(),
  amount: decimal("amount", { precision: 12, scale: 2 }).notNull(),
  reason: varchar("reason", { length: 50 }).notNull(),
  balanceBefore: decimal("balance_before", { precision: 12, scale: 2 }).notNull(),
  balanceAfter: decimal("balance_after", { precision: 12, scale: 2 }).notNull(),
  notes: text("notes"),
  createdBy: varchar("created_by"),
  idempotencyKey: varchar("idempotency_key", { length: 120 }).notNull(),
  reversalOfId: integer("reversal_of_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("idx_credit_tx_customer").on(table.customerId, table.createdAt),
  index("idx_credit_tx_org_site").on(table.organisationId, table.siteId),
  index("idx_credit_tx_order").on(table.orderId),
  uniqueIndex("idx_credit_tx_idempotency").on(table.idempotencyKey),
]);

export const subscriptionPlans = pgTable("subscription_plans", {
  id: serial("id").primaryKey(),
  organisationId: integer("organisation_id").notNull().references(() => organisations.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 100 }).notNull(),
  description: text("description"),
  status: varchar("status", { length: 20 }).notNull().default("active"),
  billingCycle: varchar("billing_cycle", { length: 20 }).notNull(),
  durationDays: integer("duration_days").notNull(),
  activationFee: decimal("activation_fee", { precision: 12, scale: 2 }).default("0"),
  recurringPrice: decimal("recurring_price", { precision: 12, scale: 2 }).notNull(),
  includedWeightKg: decimal("included_weight_kg", { precision: 10, scale: 2 }),
  includedPieces: integer("included_pieces"),
  maxOrders: integer("max_orders"),
  allowCarryForward: boolean("allow_carry_forward").default(false),
  carryForwardLimit: decimal("carry_forward_limit", { precision: 10, scale: 2 }),
  overagePricePerKg: decimal("overage_price_per_kg", { precision: 10, scale: 2 }),
  overagePricePerPiece: decimal("overage_price_per_piece", { precision: 10, scale: 2 }),
  pickupIncluded: boolean("pickup_included").default(false),
  deliveryIncluded: boolean("delivery_included").default(false),
  expressIncluded: boolean("express_included").default(false),
  priorityQueue: boolean("priority_queue").default(false),
  discountPercentage: decimal("discount_percentage", { precision: 5, scale: 2 }).default("0"),
  autoRenew: boolean("auto_renew").default(true),
  gracePeriodDays: integer("grace_period_days").default(3),
  renewalReminderDays: integer("renewal_reminder_days").default(7),
  cancellationPolicy: text("cancellation_policy"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
  deletedAt: timestamp("deleted_at"),
}, (table) => [
  index("idx_sub_plans_org").on(table.organisationId),
]);

export const subscriptionPlanServices = pgTable("subscription_plan_services", {
  id: serial("id").primaryKey(),
  subscriptionPlanId: integer("subscription_plan_id").notNull().references(() => subscriptionPlans.id, { onDelete: "cascade" }),
  serviceId: integer("service_id").notNull().references(() => services.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  uniqueIndex("idx_sub_plan_service_unique").on(table.subscriptionPlanId, table.serviceId),
]);

export const customerSubscriptions = pgTable("customer_subscriptions", {
  id: serial("id").primaryKey(),
  organisationId: integer("organisation_id").notNull().references(() => organisations.id),
  customerId: integer("customer_id").notNull().references(() => customers.id, { onDelete: "cascade" }),
  subscriptionPlanId: integer("subscription_plan_id").notNull().references(() => subscriptionPlans.id),
  membershipNumber: varchar("membership_number", { length: 50 }).notNull().unique(),
  status: varchar("status", { length: 20 }).notNull().default("active"),
  startDate: date("start_date").notNull(),
  expiryDate: date("expiry_date").notNull(),
  renewalDate: date("renewal_date"),
  nextBillingDate: date("next_billing_date"),
  remainingKg: decimal("remaining_kg", { precision: 10, scale: 2 }),
  remainingPieces: integer("remaining_pieces"),
  remainingOrders: integer("remaining_orders"),
  totalConsumedKg: decimal("total_consumed_kg", { precision: 10, scale: 2 }).default("0"),
  totalConsumedPieces: integer("total_consumed_pieces").default(0),
  totalOrdersUsed: integer("total_orders_used").default(0),
  autoRenew: boolean("auto_renew").default(true),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
  cancelledAt: timestamp("cancelled_at"),
}, (table) => [
  index("idx_customer_subs_org").on(table.organisationId),
  index("idx_customer_subs_client").on(table.customerId),
  index("idx_customer_subs_status").on(table.status),
  index("idx_customer_subs_expiry").on(table.expiryDate),
]);

export const subscriptionNotifications = pgTable("subscription_notifications", {
  id: serial("id").primaryKey(),
  organisationId: integer("organisation_id").notNull().references(() => organisations.id, { onDelete: "cascade" }),
  customerSubscriptionId: integer("customer_subscription_id").references(() => customerSubscriptions.id, { onDelete: "cascade" }),
  clientId: integer("client_id").references(() => customers.id, { onDelete: "cascade" }),
  trigger: varchar("trigger", { length: 50 }).notNull(),
  occurrenceKey: varchar("occurrence_key", { length: 100 }),
  channel: varchar("channel", { length: 20 }).notNull().default("whatsapp"),
  message: text("message"),
  whatsappUrl: text("whatsapp_url"),
  sentAt: timestamp("sent_at"),
  status: varchar("status", { length: 20 }).notNull().default("pending"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_sub_notifications_org").on(table.organisationId),
  index("idx_sub_notifications_status").on(table.status),
  uniqueIndex("idx_sub_notifications_occurrence_unique")
    .on(table.organisationId, table.customerSubscriptionId, table.trigger, table.occurrenceKey)
    .where(sql`${table.occurrenceKey} is not null`),
]);

export const loyaltyProgram = pgTable("loyalty_program", {
  id: serial("id").primaryKey(),
  organisationId: integer("organisation_id").notNull().references(() => organisations.id, { onDelete: "cascade" }),
  pointsPerOrder: integer("points_per_order").notNull().default(10),
  pointsPerFcfa: decimal("points_per_fcfa", { precision: 6, scale: 4 }),
  spendAmountPerPoint: decimal("spend_amount_per_point", { precision: 12, scale: 2 }).notNull().default("500"),
  renewalBonus: integer("renewal_bonus_points").notNull().default(50),
  referralBonus: integer("referral_bonus_points").notNull().default(100),
  rewardPointsRequired: integer("reward_points_required").notNull().default(100),
  rewardValue: decimal("reward_value", { precision: 12, scale: 2 }).notNull().default("500"),
  pointExpireDays: integer("point_expire_days"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  uniqueIndex("idx_loyalty_program_org").on(table.organisationId),
]);

export const loyaltyPoints = pgTable("loyalty_points", {
  id: serial("id").primaryKey(),
  organisationId: integer("organisation_id").notNull().references(() => organisations.id, { onDelete: "cascade" }),
  clientId: integer("client_id").notNull().references(() => customers.id, { onDelete: "cascade" }),
  points: integer("points").notNull(),
  redeemedPoints: integer("redeemed_points").notNull().default(0),
  reason: varchar("reason", { length: 100 }).notNull(),
  orderId: integer("order_id").references(() => orders.id),
  subscriptionPaymentId: integer("subscription_payment_id"),
  referredClientId: integer("referred_client_id").references(() => customers.id),
  expiresAt: timestamp("expires_at"),
  expiredAt: timestamp("expired_at"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_loyalty_points_client").on(table.clientId),
  index("idx_loyalty_points_org").on(table.organisationId),
  uniqueIndex("idx_loyalty_points_order_reason").on(table.organisationId, table.orderId, table.reason)
    .where(sql`${table.orderId} is not null`),
  uniqueIndex("idx_loyalty_points_renewal_reason").on(table.organisationId, table.subscriptionPaymentId, table.reason)
    .where(sql`${table.subscriptionPaymentId} is not null`),
  uniqueIndex("idx_loyalty_points_referral_reason").on(table.organisationId, table.referredClientId, table.reason)
    .where(sql`${table.referredClientId} is not null`),
]);

export const subscriptionTransactions = pgTable("subscription_transactions", {
  id: serial("id").primaryKey(),
  customerSubscriptionId: integer("customer_subscription_id").notNull().references(() => customerSubscriptions.id),
  orderId: integer("order_id").references(() => orders.id),
  serviceId: integer("service_id").references(() => services.id),
  kgConsumed: decimal("kg_consumed", { precision: 10, scale: 2 }),
  piecesConsumed: integer("pieces_consumed"),
  amountCovered: decimal("amount_covered", { precision: 12, scale: 2 }),
  extraAmountCharged: decimal("extra_amount_charged", { precision: 12, scale: 2 }).default("0"),
  transactionDate: timestamp("transaction_date").defaultNow(),
}, (table) => [
  index("idx_sub_transactions_sub").on(table.customerSubscriptionId),
  uniqueIndex("idx_sub_transactions_order_unique").on(table.customerSubscriptionId, table.orderId).where(sql`${table.orderId} is not null`),
]);

export const membershipSubscriptionPayments = pgTable("membership_subscription_payments", {
  id: serial("id").primaryKey(),
  subscriptionId: integer("subscription_id").notNull().references(() => customerSubscriptions.id),
  organisationId: integer("organisation_id").notNull().references(() => organisations.id),
  paymentDate: timestamp("payment_date").defaultNow(),
  amount: decimal("amount", { precision: 12, scale: 2 }).notNull(),
  paymentMethod: varchar("payment_method", { length: 50 }),
  reference: varchar("reference", { length: 100 }),
  invoiceNumber: varchar("invoice_number", { length: 50 }),
  status: varchar("status", { length: 20 }).default("completed"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_membership_sub_payments_sub").on(table.subscriptionId),
  index("idx_sub_payments_org").on(table.organisationId),
]);

export const membershipCards = pgTable("membership_cards", {
  id: serial("id").primaryKey(),
  customerSubscriptionId: integer("customer_subscription_id").notNull().references(() => customerSubscriptions.id, { onDelete: "cascade" }),
  cardNumber: varchar("card_number", { length: 50 }).notNull().unique(),
  qrCode: text("qr_code"),
  barcode: varchar("barcode", { length: 100 }),
  issueDate: date("issue_date").defaultNow(),
  expiryDate: date("expiry_date"),
  digitalCardImage: text("digital_card_image"),
  physicalPrinted: boolean("physical_printed").default(false),
  createdAt: timestamp("created_at").defaultNow(),
});

// Append-only. The latest event is the current assignment, independent of intake.
export const workshopAssignments = pgTable("workshop_assignments", {
  id: serial("id").primaryKey(),
  siteId: integer("site_id").notNull().references(() => sites.id),
  orderId: integer("order_id").notNull().references(() => orders.id),
  employeeId: integer("employee_id").references(() => employees.id, { onDelete: "set null" }),
  actorUserId: varchar("actor_user_id").notNull(),
  assignedAt: timestamp("assigned_at").notNull().defaultNow(),
}, (table) => [
  index("idx_workshop_latest").on(table.siteId, table.orderId, table.id),
]);

export const siteMembers = pgTable("site_members", {
  id: serial("id").primaryKey(),
  siteId: integer("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
  userId: varchar("user_id").notNull(),
  accessProfile: jsonb("access_profile").$type<TeamProfile>(),
  role: varchar("role", { length: 50 }).notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const siteInvitations = pgTable("site_invitations", {
  id: serial("id").primaryKey(),
  siteId: integer("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
  organisationId: integer("organisation_id").notNull().references(() => organisations.id),
  invitedBy: varchar("invited_by").notNull(),
  identifier: varchar("identifier", { length: 255 }).notNull(),
  notificationPhone: varchar("notification_phone", { length: 15 }),
  accessProfile: jsonb("access_profile").$type<TeamProfile>(),
  role: varchar("role", { length: 50 }).notNull(),
  token: varchar("token", { length: 64 }).notNull().unique(),
  status: varchar("status", { length: 20 }).notNull().default("pending"),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const securityRateLimits = pgTable("security_rate_limits", {
  bucketKey: varchar("bucket_key", { length: 64 }).primaryKey(),
  count: integer("count").notNull(),
  resetAt: timestamp("reset_at", { withTimezone: true }).notNull(),
}, (table) => [
  check("security_rate_limits_count_check", sql`${table.count} > 0`),
  index("idx_security_rate_limits_reset_at").on(table.resetAt),
]);

export const legalDocuments = pgTable("legal_documents", {
  id: serial("id").primaryKey(),
  documentType: varchar("document_type", { length: 30 }).notNull(),
  version: varchar("version", { length: 80 }).notNull(),
  title: varchar("title", { length: 255 }).notNull(),
  effectiveAt: timestamp("effective_at").notNull(),
  contentUrl: varchar("content_url", { length: 500 }).notNull(),
  documentHash: varchar("document_hash", { length: 64 }).notNull(),
  isRequired: boolean("is_required").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_legal_documents_type_version").on(table.documentType, table.version),
]);

export const legalAcceptances = pgTable("legal_acceptances", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id").notNull(),
  organisationId: integer("organisation_id"),
  siteId: integer("site_id"),
  termsVersion: varchar("terms_version", { length: 80 }).notNull(),
  privacyVersion: varchar("privacy_version", { length: 80 }).notNull(),
  cookieVersion: varchar("cookie_version", { length: 80 }).notNull(),
  documentHash: varchar("document_hash", { length: 64 }).notNull(),
  source: varchar("source", { length: 40 }).notNull(),
  ipAddress: varchar("ip_address", { length: 100 }),
  userAgent: text("user_agent"),
  metadata: jsonb("metadata").notNull().default({}),
  acceptedAt: timestamp("accepted_at").defaultNow(),
}, (table) => [
  index("idx_legal_acceptances_user_versions").on(table.userId, table.termsVersion, table.privacyVersion, table.cookieVersion),
  index("idx_legal_acceptances_organisation").on(table.organisationId),
]);

// Relations
export const customersRelations = relations(customers, ({ many }) => ({
  orders: many(orders),
  creditTransactions: many(creditTransactions),
}));

export const ordersRelations = relations(orders, ({ one, many }) => ({
  customer: one(customers, {
    fields: [orders.customerId],
    references: [customers.id],
  }),
  items: many(orderItems),
  payments: many(payments),
  garmentItems: many(garmentItems),
  statusHistory: many(orderStatusHistory),
  corrections: many(orderCorrections),
}));

export const orderItemsRelations = relations(orderItems, ({ one }) => ({
  order: one(orders, {
    fields: [orderItems.orderId],
    references: [orders.id],
  }),
  service: one(services, {
    fields: [orderItems.serviceId],
    references: [services.id],
  }),
}));

export const paymentsRelations = relations(payments, ({ one }) => ({
  order: one(orders, {
    fields: [payments.orderId],
    references: [orders.id],
  }),
}));

export const creditTransactionsRelations = relations(creditTransactions, ({ one }) => ({
  customer: one(customers, {
    fields: [creditTransactions.customerId],
    references: [customers.id],
  }),
  order: one(orders, {
    fields: [creditTransactions.orderId],
    references: [orders.id],
  }),
  payment: one(payments, {
    fields: [creditTransactions.paymentId],
    references: [payments.id],
  }),
  site: one(sites, {
    fields: [creditTransactions.siteId],
    references: [sites.id],
  }),
  organisation: one(organisations, {
    fields: [creditTransactions.organisationId],
    references: [organisations.id],
  }),
}));

export const garmentItemsRelations = relations(garmentItems, ({ one }) => ({
  order: one(orders, {
    fields: [garmentItems.orderId],
    references: [orders.id],
  }),
}));

export const orderStatusHistoryRelations = relations(orderStatusHistory, ({ one }) => ({
  order: one(orders, {
    fields: [orderStatusHistory.orderId],
    references: [orders.id],
  }),
}));

export const orderCorrectionsRelations = relations(orderCorrections, ({ one }) => ({
  order: one(orders, {
    fields: [orderCorrections.orderId],
    references: [orders.id],
  }),
}));

export const plansRelations = relations(plans, ({ many }) => ({
  subscriptions: many(subscriptions),
}));

export const subscriptionsRelations = relations(subscriptions, ({ one }) => ({
  plan: one(plans, {
    fields: [subscriptions.planId],
    references: [plans.id],
  }),
}));

export const organisationsRelations = relations(organisations, ({ many }) => ({
  sites: many(sites),
}));

export const sitesRelations = relations(sites, ({ one, many }) => ({
  organisation: one(organisations, {
    fields: [sites.organisationId],
    references: [organisations.id],
  }),
  members: many(siteMembers),
  invitations: many(siteInvitations),
}));

// Insert schemas
export const insertCustomerSchema = createInsertSchema(customers, {
  name: z.string().trim().min(1, "Customer name is required"),
}).omit({
  id: true,
  createdAt: true,
  lastVisitAt: true,
  avgDaysBetweenVisits: true,
  visitCount: true,
  expectedNextVisitDate: true,
  segment: true,
  churnRiskScore: true,
  totalRevenue: true,
  avgDepositHour: true,
  creditBalance: true,
  totalCreditAdded: true,
  totalCreditUsed: true,
});
const serviceFields = createInsertSchema(services, { category: z.string().trim() }).omit({ id: true });
// Store an empty category on creation only. A partial edit must preserve the current category.
export const insertServiceSchema = serviceFields.extend({ category: serviceFields.shape.category.default("") });
export const updateServiceSchema = serviceFields.partial();
export const insertOrderSchema = createInsertSchema(orders).omit({
  intake: true,
  id: true,
  orderReference: true,
  createdAt: true,
  updatedAt: true,
  totalAmount: true,
  readyAt: true,
  deliveredAt: true,
  cancelledAt: true,
});
export const insertOrderItemSchema = createInsertSchema(orderItems).omit({ id: true });
export const insertPaymentSchema = createInsertSchema(payments)
  .omit({ id: true })
  .extend({ date: z.coerce.date().optional() });
export const insertGarmentItemSchema = createInsertSchema(garmentItems).omit({ id: true, returnedForTreatment: true, returnStage: true, returnNotes: true, returnedAt: true, resolvedAt: true, qualityCheckedQuantity: true, handedOverQuantity: true, qualityCheckedAt: true, qualityCheckedBy: true, handedOverAt: true, handedOverBy: true });
export const insertExpenditureSchema = createInsertSchema(expenditures).omit({ id: true });
export const insertMachineSchema = createInsertSchema(machines).omit({ id: true, createdAt: true, cycleCount: true, totalKgProcessed: true, utilizationRate: true });
export const insertEmployeeSchema = createInsertSchema(employees).omit({ id: true, createdAt: true, productivityScore: true });
export const insertEmployeeActivitySchema = createInsertSchema(employeeActivities).omit({ id: true, createdAt: true });
export const insertEmployeeAttendanceSchema = createInsertSchema(employeeAttendance).omit({ id: true, createdAt: true });
export const insertMachineUsageSchema = createInsertSchema(machineUsage).omit({ id: true, createdAt: true });
export const insertPlanSchema = createInsertSchema(plans).omit({ id: true, createdAt: true });
export const insertSubscriptionSchema = createInsertSchema(subscriptions).omit({ id: true, createdAt: true, ordersUsed: true });
export const insertOrderStatusHistorySchema = createInsertSchema(orderStatusHistory).omit({ id: true, changedAt: true });
export const insertOrderDraftSchema = createInsertSchema(orderDrafts).omit({ id: true, createdAt: true, updatedAt: true });
export const insertBusinessSettingsSchema = createInsertSchema(businessSettings)
  .omit({ id: true, userId: true, updatedAt: true })
  .extend({
    whatsappAppPreference: z.enum(["ask", "whatsapp", "business"]).optional(),
  });
export const insertSiteSchema = createInsertSchema(sites).omit({ id: true, createdAt: true });
export const insertSiteMemberSchema = createInsertSchema(siteMembers).omit({ id: true, createdAt: true });
export const insertSiteInvitationSchema = createInsertSchema(siteInvitations).omit({ id: true, createdAt: true });
export const insertLegalAcceptanceSchema = createInsertSchema(legalAcceptances).omit({ id: true, acceptedAt: true });
export const insertGarmentReturnCaseSchema = createInsertSchema(garmentReturnCases).omit({ id: true, createdAt: true, updatedAt: true });
export const insertDailySiteReportSchema = createInsertSchema(dailySiteReports).omit({ id: true, createdAt: true, updatedAt: true });
export const insertGarmentReturnEventSchema = createInsertSchema(garmentReturnEvents).omit({ id: true, createdAt: true });

// Types
export type Customer = typeof customers.$inferSelect;
export type InsertCustomer = z.infer<typeof insertCustomerSchema>;

export type Service = typeof services.$inferSelect;
export type InsertService = z.infer<typeof insertServiceSchema>;

export type Order = typeof orders.$inferSelect;
export type InsertOrder = z.infer<typeof insertOrderSchema>;

export type OrderItem = typeof orderItems.$inferSelect;
export type InsertOrderItem = z.infer<typeof insertOrderItemSchema>;

export type Payment = typeof payments.$inferSelect;
export type InsertPayment = z.infer<typeof insertPaymentSchema>;

export type GarmentItem = typeof garmentItems.$inferSelect;
export type InsertGarmentItem = z.infer<typeof insertGarmentItemSchema>;

export type Expenditure = typeof expenditures.$inferSelect;
export type InsertExpenditure = z.infer<typeof insertExpenditureSchema>;

export type Machine = typeof machines.$inferSelect;
export type InsertMachine = z.infer<typeof insertMachineSchema>;

export type Employee = typeof employees.$inferSelect;
export type InsertEmployee = z.infer<typeof insertEmployeeSchema>;

export type EmployeeActivity = typeof employeeActivities.$inferSelect;
export type InsertEmployeeActivity = z.infer<typeof insertEmployeeActivitySchema>;

export type EmployeeAttendance = typeof employeeAttendance.$inferSelect;
export type InsertEmployeeAttendance = z.infer<typeof insertEmployeeAttendanceSchema>;

export type MachineUsage = typeof machineUsage.$inferSelect;
export type ProductionCycle = typeof productionCycles.$inferSelect;
export type ProductionCycleOrder = typeof productionCycleOrders.$inferSelect;
export type InsertMachineUsage = z.infer<typeof insertMachineUsageSchema>;

export type Plan = typeof plans.$inferSelect;
export type InsertPlan = z.infer<typeof insertPlanSchema>;

export type Subscription = typeof subscriptions.$inferSelect;
export type InsertSubscription = z.infer<typeof insertSubscriptionSchema>;

export type SubscriptionPayment = typeof subscriptionPayments.$inferSelect;

export type OrderStatusHistoryEntry = typeof orderStatusHistory.$inferSelect;
export type OrderDraft = typeof orderDrafts.$inferSelect;

export type BusinessSettings = typeof businessSettings.$inferSelect;
export type InsertBusinessSettings = z.infer<typeof insertBusinessSettingsSchema>;

export type Organisation = typeof organisations.$inferSelect;
export type Site = typeof sites.$inferSelect;
export type SiteMember = typeof siteMembers.$inferSelect;
export type SiteInvitation = typeof siteInvitations.$inferSelect;
export type InsertSite = z.infer<typeof insertSiteSchema>;
export type LegalDocument = typeof legalDocuments.$inferSelect;
export type LegalAcceptance = typeof legalAcceptances.$inferSelect;
export type InsertLegalAcceptance = z.infer<typeof insertLegalAcceptanceSchema>;
export type GarmentReturnCase = typeof garmentReturnCases.$inferSelect;
export type GarmentReturnEvent = typeof garmentReturnEvents.$inferSelect;
export type GarmentReturnAttachment = typeof garmentReturnAttachments.$inferSelect;
export type DailySiteReport = typeof dailySiteReports.$inferSelect;
export type DailySiteReportComment = typeof dailySiteReportComments.$inferSelect;

export type OrderWithCustomer = Order & {
  customer: Customer;
  orderNumber?: number | string;
  legacyOrderNumber?: number;
  correctedFrom?: { orderReference: string | null; legacyOrderNumber: number };
};
export type PaymentWithEmployee = Payment & { collectedByEmployee?: Employee | null };
export type OrderWithDetails = OrderWithCustomer & { items: (OrderItem & { service: Service })[], payments: PaymentWithEmployee[], garmentItems: GarmentItem[], statusHistory?: OrderStatusHistoryEntry[], corrections?: (typeof orderCorrections.$inferSelect)[], createdByEmployee?: Employee | null };
export type SubscriptionWithPlan = Subscription & { plan: Plan };

export const calculatorLeads = pgTable("calculator_leads", {
  id: serial("id").primaryKey(),

  firstName:      varchar("first_name", { length: 100 }),
  lastName:       varchar("last_name", { length: 100 }),
  phone:          varchar("phone", { length: 50 }),
  whatsapp:       varchar("whatsapp", { length: 50 }),
  whatsappOptIn:  boolean("whatsapp_opt_in").default(true),
  email:          varchar("email", { length: 255 }),
  country:        varchar("country", { length: 100 }).notNull(),
  city:           varchar("city", { length: 100 }).notNull(),
  contactZone:    varchar("contact_zone", { length: 20 }),
  referralSource: varchar("referral_source", { length: 100 }),

  pressingType:  varchar("pressing_type", { length: 50 }),
  dailyCapacity: varchar("daily_capacity", { length: 50 }),

  estimatedMinBudget:  integer("estimated_min_budget"),
  estimatedMaxBudget:  integer("estimated_max_budget"),
  currency:            varchar("currency", { length: 10 }).default("FCFA"),
  aiReportJson:        text("ai_report_json"),
  aiReportGeneratedAt: timestamp("ai_report_generated_at"),
  reportUrl:           varchar("report_url", { length: 500 }),
  pdfGeneratedAt:      timestamp("pdf_generated_at"),

  whatsappSent:   boolean("whatsapp_sent").default(false),
  whatsappSentAt: timestamp("whatsapp_sent_at"),

  convertedToTrial:    boolean("converted_to_trial").default(false),
  convertedToTraining: boolean("converted_to_training").default(false),
  expertContactedAt:   timestamp("expert_contacted_at"),

  utmSource:   varchar("utm_source", { length: 100 }),
  utmMedium:   varchar("utm_medium", { length: 100 }),
  utmCampaign: varchar("utm_campaign", { length: 100 }),

  completedPage1: boolean("completed_page1").default(false),
  completedPage2: boolean("completed_page2").default(false),
  completedPage3: boolean("completed_page3").default(false),
  completedPage4: boolean("completed_page4").default(false),

  createdAt: timestamp("created_at").defaultNow(),
});

export type CalculatorLead = typeof calculatorLeads.$inferSelect;

export const diagnosticLeads = pgTable("diagnostic_leads", {
  id: serial("id").primaryKey(),
  fullName:     varchar("full_name",     { length: 200 }),
  phone:        varchar("phone",         { length: 50 }),
  email:        varchar("email",         { length: 255 }),
  country:      varchar("country",       { length: 100 }),
  city:         varchar("city",          { length: 100 }),
  businessName: varchar("business_name", { length: 200 }),
  yearCreated:  varchar("year_created",  { length: 10 }),
  employees:    varchar("employees",     { length: 20 }),
  activityType: varchar("activity_type", { length: 50 }),
  objectives:   text("objectives").array(),
  answers:      jsonb("answers"),
  totalScore:   integer("total_score"),
  level:        varchar("level",      { length: 100 }),
  riskIndex:    varchar("risk_index", { length: 50 }),
  completedAt:  timestamp("completed_at"),
  createdAt:    timestamp("created_at").defaultNow(),
});

export type DiagnosticLead = typeof diagnosticLeads.$inferSelect;

export const leadsCalculateurRentabilite = pgTable("leads_calculateur_rentabilite", {
  id: serial("id").primaryKey(),
  name:    varchar("name",    { length: 200 }).notNull(),
  country: varchar("country", { length: 100 }).notNull(),
  city:    varchar("city",    { length: 100 }).notNull(),
  phone:   varchar("phone",   { length: 50  }).notNull(),
  email:   varchar("email",   { length: 255 }).notNull(),
  status:          varchar("status", { length: 30 }).default("pending_calculation"),
  calculationJson: jsonb("calculation_json"),
  completedAt:     timestamp("completed_at"),
  createdAt:       timestamp("created_at").defaultNow(),
});

export type LeadCalculateurRentabilite = typeof leadsCalculateurRentabilite.$inferSelect;

// SaaS billing v5: additive schema, provisioned by a reviewed migration only.
export const saasAccounts = pgTable("saas_accounts", {
  organisationId: integer("organisation_id").primaryKey().references(() => organisations.id),
  state: jsonb("state").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
export const saasInvoices = pgTable("saas_invoices", {
  providerEnvironment: text("provider_environment").notNull().default("sandbox"),
  id: uuid("id").primaryKey(),
  organisationId: integer("organisation_id").notNull().references(() => organisations.id),
  quote: jsonb("quote").notNull(),
  totalXaf: integer("total_xaf").notNull(),
  status: varchar("status", { length: 20 }).notNull().default("quoted"),
  checkoutId: uuid("checkout_id").unique(),
  checkoutCode: text("checkout_code"),
  redirectUrl: text("redirect_url"),
  providerStatus: varchar("provider_status", { length: 20 }),
  paymentSource: text("payment_source"),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [check("saas_invoice_positive", sql`${table.totalXaf} >= 0`), index("saas_invoice_organisation").on(table.organisationId, table.createdAt)]);
export const saasEvents = pgTable("saas_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  organisationId: integer("organisation_id").notNull().references(() => organisations.id),
  action: text("action").notNull(), details: jsonb("details").notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
export const saasNotices = pgTable("saas_notices", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  organisationId: integer("organisation_id").notNull().references(() => organisations.id),
  noticeKey: text("notice_key").notNull(), kind: text("kind").notNull(),
  details: jsonb("details").notNull().default({}),
  deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [uniqueIndex("saas_notice_unique").on(table.organisationId, table.noticeKey)]);
export const saasReceiptSnapshots = pgTable("saas_receipt_snapshots", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  organisationId: integer("organisation_id").notNull().references(() => organisations.id),
  orderId: integer("order_id").notNull().references(() => orders.id),
  receiptKey: text("receipt_key").notNull(),
  html: text("html").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [uniqueIndex("saas_receipt_unique").on(table.organisationId, table.receiptKey)]);

// Consent-based public acquisition only; deliberately no user/customer/IP columns.
export const marketingAcquisitionEvents = pgTable("marketing_acquisition_events", {
  eventId: uuid("event_id").primaryKey(), journeyId: uuid("journey_id").notNull(),
  occurredAt: timestamp("occurred_at", {withTimezone:true}).notNull().defaultNow(),
  event:text("event").notNull(), page:text("page").notNull(), source:text("source").notNull(), evidence:text("evidence").notNull(),
  campaign:varchar("campaign",{length:40}).notNull().default(""), content:varchar("content",{length:40}).notNull().default(""), environment:text("environment").notNull(),
}, t=>[
  uniqueIndex("marketing_one_registration_per_journey").on(t.journeyId).where(sql`${t.event} = 'signup_completed'`),
  index("marketing_acquisition_period").on(t.occurredAt,t.source).where(sql`${t.environment} = 'production'`),
  check("marketing_acquisition_events_event_check",sql`${t.event} IN ('marketing_visit','whatsapp_clicked','signup_started','demo_started','signup_completed')`),
  check("marketing_acquisition_events_page_check",sql`${t.page} IN ('/','/xpresspro','/xpress-consulting','/xpress-clean','/rencontre','/auth')`),
  check("marketing_acquisition_events_source_check",sql`${t.source} IN ('tiktok','facebook','whatsapp','linkedin','youtube','direct_unknown')`),
  check("marketing_acquisition_events_evidence_check",sql`${t.evidence} IN ('utm','referrer','unknown')`),
  check("marketing_acquisition_events_environment_check",sql`${t.environment} IN ('production','test')`),
]);


// Sales attribution is independent of marketing measurement and public statistics.
export const salesRepresentatives = pgTable("sales_representatives", {
 id: serial("id").primaryKey(), name: varchar("name", {length:120}).notNull(), country: varchar("country", {length:2}).notNull(),
 publicCode: varchar("public_code",{length:16}),
 code: varchar("code", {length:23}).notNull().unique(), active: boolean("active").notNull().default(true),
 environment: text("environment").notNull(), createdBy: varchar("created_by").notNull().references(()=>users.id),
 createdAt: timestamp("created_at", {withTimezone:true}).notNull().defaultNow(),
},t=>[uniqueIndex("sales_representatives_public_code").on(t.publicCode),check("sales_rep_environment",sql`${t.environment} IN ('test','production')`),check("sales_rep_country",sql`${t.country} ~ '^[A-Z]{2}$'`),check("sales_rep_code",sql`${t.code} ~ '^[A-Z]{2}-[A-F0-9]{20}$'`)]);
export const salesRegistrations = pgTable("sales_registrations", {
 userId: varchar("user_id").primaryKey().references(()=>users.id), representativeId: integer("representative_id").notNull().references(()=>salesRepresentatives.id),
 organisationId: integer("organisation_id").unique().references(()=>organisations.id), country:varchar("country",{length:2}).notNull(), environment:text("environment").notNull(),
 createdAt:timestamp("created_at",{withTimezone:true}).notNull().defaultNow(),
},t=>[index("sales_registrations_representative").on(t.representativeId,t.createdAt),check("sales_registration_environment",sql`${t.environment} IN ('test','production')`)]);
export const salesAdminEvents = pgTable("sales_admin_events", {
 id:bigserial("id",{mode:"number"}).primaryKey(), actorId:varchar("actor_id").notNull().references(()=>users.id),
 representativeId:integer("representative_id").notNull().references(()=>salesRepresentatives.id), action:text("action").notNull(),
 createdAt:timestamp("created_at",{withTimezone:true}).notNull().defaultNow(),
},t=>[check("sales_admin_action",sql`${t.action} IN ('created','activated','disabled')`)]);


// Additional personal capability. Merchant identity, seats and access remain unchanged.
export const salesUserAccess = pgTable("sales_user_access", {
 representativeId:integer("representative_id").primaryKey().references(()=>salesRepresentatives.id),
 userId:varchar("user_id").notNull().references(()=>users.id),environment:text("environment").notNull(),
 createdBy:varchar("created_by").notNull().references(()=>users.id),createdAt:timestamp("created_at",{withTimezone:true}).notNull().defaultNow(),
},t=>[uniqueIndex("sales_user_access_user_environment").on(t.userId,t.environment),check("sales_user_access_environment",sql`${t.environment} IN ('test','production')`)]);
export const salesUserAccessEvents = pgTable("sales_user_access_events", {
 id:bigserial("id",{mode:"number"}).primaryKey(),representativeId:integer("representative_id").notNull().references(()=>salesRepresentatives.id),
 userId:varchar("user_id").notNull().references(()=>users.id),actorId:varchar("actor_id").notNull().references(()=>users.id),
 action:text("action").notNull(),createdAt:timestamp("created_at",{withTimezone:true}).notNull().defaultNow(),
},t=>[check("sales_user_access_action",sql`${t.action} IN ('linked','activated','disabled')`)]);

// Retained legacy records only. No separate login or invitation endpoint accepts them.
export const salesAccounts = pgTable("sales_accounts", {
 id:uuid("id").primaryKey(), representativeId:integer("representative_id").notNull().unique().references(()=>salesRepresentatives.id),
 email:text("email").notNull().unique(), passwordHash:text("password_hash"), active:boolean("active").notNull().default(false),
 authVersion:integer("auth_version").notNull().default(1),environment:text("environment").notNull(),
 createdAt:timestamp("created_at",{withTimezone:true}).notNull().defaultNow(),activatedAt:timestamp("activated_at",{withTimezone:true}),
},t=>[check("sales_account_email",sql`${t.email}=lower(trim(${t.email}))`),check("sales_account_environment",sql`${t.environment} IN ('test','production')`)]);
export const salesInvitations = pgTable("sales_invitations", {
 id:uuid("id").primaryKey(),accountId:uuid("account_id").notNull().references(()=>salesAccounts.id), tokenHash:varchar("token_hash",{length:64}).notNull().unique(),
 expiresAt:timestamp("expires_at",{withTimezone:true}).notNull(),usedAt:timestamp("used_at",{withTimezone:true}),revokedAt:timestamp("revoked_at",{withTimezone:true}),
 deliveryStatus:text("delivery_status").notNull().default("pending"),createdBy:varchar("created_by").notNull().references(()=>users.id),createdAt:timestamp("created_at",{withTimezone:true}).notNull().defaultNow(),
},t=>[index("sales_invitations_account").on(t.accountId,t.createdAt),check("sales_invitation_delivery",sql`${t.deliveryStatus} IN ('pending','preview','sent','failed')`)]);
export const salesAccessEvents = pgTable("sales_access_events", {
 id:bigserial("id",{mode:"number"}).primaryKey(),accountId:uuid("account_id").notNull().references(()=>salesAccounts.id),adminId:varchar("admin_id").references(()=>users.id),action:text("action").notNull(),createdAt:timestamp("created_at",{withTimezone:true}).notNull().defaultNow(),
},t=>[check("sales_access_action",sql`${t.action} IN ('invited','invitation_failed','accepted','suspended','reactivated','login','logout')`)]);

// Storefront V1: additive, enabled only after the reviewed migration is applied.
export const storefronts = pgTable("storefronts", {
  id: serial("id").primaryKey(), organisationId: integer("organisation_id").notNull().references(() => organisations.id),
  siteId: integer("site_id").notNull().unique().references(() => sites.id), slug: varchar("slug", { length: 70 }).notNull().unique(),
  name: text("name").notNull(), description: text("description").notNull(), address: text("address").notNull(),
  hours: text("hours").notNull(), whatsapp: varchar("whatsapp", { length: 20 }).notNull(), currency: varchar("currency", { length: 3 }).notNull(),
  published: boolean("published").notNull().default(false), weightsAcknowledged: boolean("weights_acknowledged").notNull().default(false),
  weights: jsonb("weights").$type<WeightReference[]>().notNull(), version: integer("version").notNull().default(1),
  branding: jsonb("branding").$type<StorefrontBranding>().notNull().default(DEFAULT_BRANDING),
  minimumAdjustmentServiceId: integer("minimum_adjustment_service_id").references(() => services.id),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [check("storefront_version_positive", sql`${t.version} > 0`)]);

export const storefrontServices = pgTable("storefront_services", {
  id: serial("id").primaryKey(), storefrontId: integer("storefront_id").notNull().references(() => storefronts.id),
  serviceId: integer("service_id").notNull().references(() => services.id), mode: text("mode").$type<PublicService["mode"]>().notNull(),
}, t => [uniqueIndex("storefront_service_unique").on(t.storefrontId, t.serviceId), check("storefront_service_mode", sql`${t.mode} IN ('piece','kg','quote')`)]);

export const storefrontRequests = pgTable("storefront_requests", {
  id: uuid("id").primaryKey(), reference: varchar("reference", { length: 32 }).notNull().unique(),
  storefrontId: integer("storefront_id").notNull().references(() => storefronts.id),
  siteId: integer("site_id").notNull().references(() => sites.id), organisationId: integer("organisation_id").notNull().references(() => organisations.id),
  requestKey: uuid("request_key").notNull(), trackingHash: varchar("tracking_hash", { length: 64 }).notNull().unique(),
  bodyFingerprint: varchar("body_fingerprint", { length: 64 }).notNull(),
  customerName: text("customer_name").notNull(), phone: varchar("phone", { length: 20 }).notNull(), note: text("note").notNull(),
  lines: jsonb("lines").$type<CartLine[]>().notNull(), serviceSnapshot: jsonb("service_snapshot").$type<PublicService[]>().notNull(),
  weightSnapshot: jsonb("weight_snapshot").$type<WeightReference[]>().notNull(),
  estimate: jsonb("estimate").$type<StorefrontQuote>().notNull(), finalQuote: jsonb("final_quote").$type<StorefrontQuote>(),
  status: text("status").notNull().default("submitted"), version: integer("version").notNull().default(1),
  acceptedVersion: integer("accepted_version"), receivedAt: timestamp("received_at", { withTimezone: true }),
  convertedOrderId: integer("converted_order_id").unique().references(() => orders.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [uniqueIndex("storefront_request_idempotency").on(t.storefrontId, t.requestKey), index("storefront_request_inbox").on(t.siteId, t.createdAt),
  check("storefront_request_status", sql`${t.status} IN ('submitted','awaiting_dropoff','awaiting_customer_approval','ready_to_convert','converted','rejected','cancelled')`),
  check("storefront_request_version", sql`${t.version} > 0`)]);

export const storefrontEvents = pgTable("storefront_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(), requestId: uuid("request_id").notNull().references(() => storefrontRequests.id),
  actorId: varchar("actor_id").references(() => users.id), action: text("action").notNull(), version: integer("version").notNull(),
  note: text("note"), quote: jsonb("quote").$type<StorefrontQuote>(), createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [index("storefront_event_request").on(t.requestId, t.id)]);

export const agencyPushDevices = pgTable("agency_push_devices", {
  id: uuid("id").primaryKey().defaultRandom(),
  endpoint: text("endpoint").notNull().unique(),
  keys: jsonb("keys").notNull(),
  sid: varchar("sid").notNull().references(() => sessions.sid, { onDelete: "cascade" }),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  siteId: integer("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
  organisationId: integer("organisation_id").notNull().references(() => organisations.id, { onDelete: "cascade" }),
  enabled: boolean("enabled").notNull(),
  silent: boolean("silent").notNull(),
  lastTest: timestamp("last_test", { withTimezone: true }),
}, t => [index("agency_push_site").on(t.siteId, t.organisationId).where(sql`enabled`)]);

export const agencyPushJobs = pgTable("agency_push_jobs", {
  id: uuid("id").primaryKey().defaultRandom(),
  deviceId: uuid("device_id").notNull().references(() => agencyPushDevices.id, { onDelete: "cascade" }),
  requestId: uuid("request_id"),
  due: timestamp("due", { withTimezone: true }).notNull().defaultNow(),
  attempts: integer("attempts").notNull().default(0),
}, t => [index("agency_push_due").on(t.due), uniqueIndex("agency_push_device_request").on(t.deviceId, t.requestId)]);
