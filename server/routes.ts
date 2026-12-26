import { MachineUnavailable } from "./lib/machine-availability";
import { assignmentSchema, checkAllSchema } from "@shared/workshop";
import { assignOrders, AssignmentConflict, cycleCandidates, validLoad, workshopRows } from "./lib/workshop";
import { pageFilters, readOrderPage } from "./lib/order-page";
import { readPolicy, saveRule, recordRuns, automationPage } from "./lib/automation-rules";
import { evaluateAutomations } from "./lib/automation-feed";
import { automationHealth } from "./lib/automation-worker";
import {applyAction, notificationRights} from "./lib/notification-centre";
import { readAgencyAlerts, shopAlerts } from "./lib/agency-alerts";
import { registerPlatformTeamAccess } from "./lib/platform-team-access";
import { projectTeamOrder } from "./lib/team-access-policy";
import { getReception, searchReception } from "./lib/reception";
import { permits, teamAssignment } from "@shared/team-access";
import { registerConsultingPurchasesAdmin } from "./lib/consulting-purchases-admin";
import { registerConsultingPromosAdmin } from "./lib/consulting-promos";
import { courseMode } from "./lib/consulting-course-payments";
import { salesSameOrigin } from "./lib/sales-portal-routes";
import { registerLaunchAdmin } from "./lib/consulting-launch";
import { AmbassadorAccess } from './lib/ambassador-access';
import { newTeamInvitation } from "@shared/team-invitation";
import { configuredAgencyPush } from "./lib/agency-push";
import { registerStorefrontRoutes } from "./lib/storefront-routes";
import { StorefrontService } from "./lib/storefront-service";
import { StorefrontError } from "./lib/storefront-pricing";
import { respondCashbookDatabaseError } from './lib/cashbook-errors';
import { registerPromoRoutes } from "./lib/saas-promo-routes";
import { registerConsultingPilot } from "./lib/consulting-pilot";
import { registerTrainingRoutes } from "./lib/training";
import {CustomerFollowUps} from "./lib/customer-follow-ups";
import {registerCustomerFollowUpRoutes} from "./lib/customer-follow-up-routes";
import { customerFollowUpSummary } from "./lib/customer-risk";
import { registerAmbassadorRoutes } from "./lib/ambassador-routes";
import { registerSalesPortalRoutes } from "./lib/sales-portal-routes";
import { registerSalesRoutes } from "./lib/sales-referrals";
import { garmentControlReportHandler } from "./lib/garment-control-report";
import { STARTER_SETTINGS_FIELDS } from "../shared/starter-receipt";
import { registerAcquisitionRoutes } from "./lib/acquisition";
import { saasOrganisationDeferred } from "./lib/saas-deferred";
import { getPilotageOverview } from "./lib/pilotage-overview";
import { registerCashbookRoutes } from "./lib/cashbook-routes";
import { registerSaasRoutes } from "./lib/saas-routes";
import { registerPawapayNotificationReceivers } from "./lib/pawapay-notification-receivers";
import { saasEnabled, saasRequestEnabled, saasStore, saasUserDeferred } from "./lib/saas-runtime";
import { standardSaasSettings } from "./lib/saas-access";
import { SAAS_PLANS } from "@shared/saas-plans";
import type { Express } from "express";
import type { Server } from "http";
import { storage } from "./storage";
import { api, errorSchemas, createOrderWithItemsSchema } from "@shared/routes";
import { z } from "zod";
import { pipeline } from "node:stream/promises";
import { ledgerCsv, ledgerFilters, ledgerPage, ledgerPeriod, ledgerQuery, pageSize } from "./lib/payment-ledger";
import { financialTimeZone } from "./lib/financial-time-zone";
import { setupAuth, registerAuthRoutes, isAuthenticated } from "./replit_integrations/auth";
import { registerCalculatorRoutes } from "./lib/calculator-routes";
import { registerDiagnosticRoutes } from "./lib/diagnostic-routes";
import { registerLegalRoutes } from "./lib/legal-routes";
import { registerRentabiliteRoutes } from "./lib/rentabilite-routes";
import { insertBusinessSettingsSchema, insertEmployeeSchema, insertExpenditureSchema, insertMachineSchema, orderDrafts, orders, orderStatusHistory, sites } from "@shared/schema";
import { decisionRange, employeePerformanceSql } from "./lib/decision-support";
import { cashResult } from "../shared/decision-support";
import { previousReportingPeriod, shiftReportingDate, reportingDateRange, reportingDateString, validReportingTimeZone } from "./lib/reporting-date";
import { getBusinessEvolution } from "./lib/business-evolution";
import { registerSiteInvestmentRoutes } from "./lib/site-investment";
import { registerCashControl } from "./lib/cash-control";
import { registerSiteTreasuryRoutes, type TreasuryTransaction } from "./lib/site-treasury";
import { startTemporalIntelligenceJob } from "./lib/temporal-intelligence";
import { hasSaasFeature } from "@shared/saas-plans";
import { customers as customerTable, services as serviceTable, subscriptionPlans, subscriptionPlanServices, siteTransportRates } from "@shared/schema";
import { transportSchema, defaultTransport } from "@shared/order-intake";
import { orderWhatsAppPhone } from "@shared/order-whatsapp";
import { cancellationActors } from "./lib/cancellation-actors";
import { clockPattern } from "@shared/order-dates";
import { depositDate } from "./lib/deposit-date";
import { IntakeError, saveIntake } from "./lib/order-intake";
import { ensureOrderItemQuantitySupportsDecimals } from "./lib/order-item-quantity-schema";
import { requirePlanManager, notifyIntakeUsage, registerMembershipRoutes } from "./lib/membership-routes";
import { restoreSubscriptionUsageForCancelledOrder } from "./lib/membership-routes";
import { addDecimals, compareDecimals, isIntegerDecimal, multiplyDecimal, normalizeDecimalInput } from "@shared/exact-decimal";
import { invalidateSubscriptionDashboard, registerSubscriptionDashboardRoutes } from "./lib/subscription-dashboard";
import { registerSubscriptionNotificationRoutes } from "./lib/subscription-notifications";
import { recordSecurityAudit } from "./lib/security-audit";
import { registerGarmentReturnRoutes } from "./lib/garment-return-routes";
import { registerPurchaseRoutes, linkedPurchaseExpenses } from "./lib/inventory-purchases";
import { registerProductionMargins } from "./lib/production-margins";
import { registerCycleDosing } from "./lib/cycle-dosing";
import { registerInventoryRoutes } from "./lib/inventory-routes";
import { registerDailySiteReportRoutes } from "./lib/daily-site-report-routes";
import { awardOrderPoints, awardReferralPoints } from "./lib/loyalty";
import {
  addManualCredit,
  CREDIT_REASONS,
  CreditOperationError,
  recordPaymentWithCredit,
} from "./lib/customer-credit";
import { db, pool } from "./db";
import {
  createCorrectedOrderCopy,
  editOrderControlled,
  getOrderCorrectionEligibility,
  OrderCorrectionError,
} from "./lib/order-corrections";
import { requirePlatformAdmin, registerPlatformAdminRoutes } from "./lib/platform-admin-routes";
import { registerPawapaySandboxCallback } from "./lib/pawapay-sandbox-callback";
import { registerPawapaySandboxCheckoutRoutes } from "./lib/pawapay-sandbox-checkout-routes";
import { rateLimit } from "./lib/rate-limit";
import { and, count, desc, eq, inArray, sql } from "drizzle-orm";
import { refreshCustomerAnalyticsFromHistory } from "./lib/temporal-intelligence";
import { GarmentVerificationError } from "./lib/garment-verification";

function sanitizeNumeric(obj: Record<string, any>, fields: string[]): Record<string, any> {
  const out = { ...obj };
  for (const f of fields) {
    if (f in out) {
      const v = out[f];
      if (v === "" || v === null || v === undefined) {
        out[f] = null;
      } else {
        const n = Number(v);
        out[f] = isNaN(n) ? null : String(n);
      }
    }
  }
  return out;
}

function sanitizeInteger(obj: Record<string, any>, fields: string[]): Record<string, any> {
  const out = { ...obj };
  for (const f of fields) {
    if (f in out) {
      const v = out[f];
      if (v === "" || v === null || v === undefined) {
        out[f] = null;
      } else {
        const n = Number(v);
        out[f] = Number.isInteger(n) ? n : null;
      }
    }
  }
  return out;
}

function sanitizeDates(obj: Record<string, any>, fields: string[]): Record<string, any> {
  const out = { ...obj };
  for (const f of fields) {
    if (f in out) {
      const v = out[f];
      if (v === "" || v === null || v === undefined) {
        out[f] = null;
      } else if (typeof v === "string" || v instanceof Date) {
        const date = new Date(v);
        out[f] = Number.isNaN(date.getTime()) ? null : date;
      }
    }
  }
  return out;
}

function scopedSites(req: any): number[] {
  return Array.isArray(req.siteScope) ? req.siteScope : [];
}

function reportingTimeZone(req: any): string {
  return validReportingTimeZone(req.get("X-Client-Timezone"));
}

function financialZone(req: any, sites = scopedSites(req)) {
  return financialTimeZone(pool, sites, reportingTimeZone(req));
}

function orgScopedSites(req: any): number[] {
  return Array.isArray(req.organisationSiteScope) ? req.organisationSiteScope : scopedSites(req);
}

function managementSites(req: any, scope = scopedSites(req)): number[] {
  return scope.filter(id => req.managedSiteIds?.includes(id));
}

function pilotageSites(req: any) {
  return permits(req.teamProfile, "pilotage") ? scopedSites(req) : managementSites(req);
}

function reportSiteScope(req: any): number[] | null {
  const allowed = (ids: number[]) => permits(req.teamProfile, "reports") ? ids : managementSites(req, ids);
  const scope = requestedReportSites(req);
  if (!scope) return null;
  const selected = allowed(scope);
  return selected.length ? selected : null;
}

function requestedReportSites(req: any): number[] | null {
  const requested = req.query.site;
  if (requested === undefined || requested === "current") return scopedSites(req);
  const allowed = orgScopedSites(req);
  if (requested === "all") return allowed;
  const siteId = Number(requested);
  return Number.isInteger(siteId) && allowed.includes(siteId) ? [siteId] : null;
}

function resolveWriteSiteId(req: any): number | null {
  if (typeof req.siteId === "number" && Number.isInteger(req.siteId)) {
    return req.siteId;
  }
  const authorizedSiteIds = Array.isArray(req.authorizedSiteIds) ? req.authorizedSiteIds : [];
  if (authorizedSiteIds.length === 1) return authorizedSiteIds[0];
  // "All Sites" mode is intentionally read-only when multiple sites are available.
  return null;
}

function requireWriteSite(req: any, res: any): number | null {
  const siteId = resolveWriteSiteId(req);
  if (siteId === null) {
    res.status(400).json({
      message: "Select a specific site before saving. All Sites is read-only for creating records.",
    });
    return null;
  }
  return siteId;
}

function pickSiteUpdate(data: Record<string, any>) {
  const out: Record<string, string> = {};
  for (const key of ["name", "address", "city", "phone"]) {
    if (typeof data[key] === "string") out[key] = data[key];
  }
  return out;
}

async function canAccessSite(req: any, siteId: number): Promise<boolean> {
  return Array.isArray(req.authorizedSiteIds) && req.authorizedSiteIds.includes(siteId);
}

async function canAccessCustomer(req: any, customerId: number): Promise<boolean> {
  const customer = await storage.getCustomer(customerId);
  return !!customer && customer.siteId != null && scopedSites(req).includes(customer.siteId);
}

async function canAccessService(req: any, serviceId: number): Promise<boolean> {
  const service = await storage.getService(serviceId);
  if (!service || service.siteId == null || !Number.isInteger(Number(req.organisationId))) return false;
  const serviceSite = await storage.getSite(service.siteId);
  return !!serviceSite && serviceSite.organisationId === Number(req.organisationId);
}

async function canAccessOrder(req: any, orderId: number): Promise<boolean> {
  const order = await storage.getOrder(orderId);
  return !!order && order.siteId != null && (await canAccessSite(req, order.siteId));
}

async function canAccessMachine(req: any, machineId: number): Promise<boolean> {
  const machine = await storage.getMachine(machineId);
  return !!machine && machine.siteId != null && (await canAccessSite(req, machine.siteId));
}

async function canAccessEmployee(req: any, employeeId: number): Promise<boolean> {
  const employee = await storage.getEmployee(employeeId);
  return !!employee && employee.siteId != null && (await canAccessSite(req, employee.siteId));
}

async function canAccessExpenditure(req: any, expenditureId: number): Promise<boolean> {
  const expenditure = await storage.getExpenditure(expenditureId);
  return !!expenditure && expenditure.siteId != null && (await canAccessSite(req, expenditure.siteId));
}

async function effectiveSiteRole(req: any, siteId: number): Promise<string | null> {
  const userId = (req.session as any)?.userId as string | undefined;
  if (!userId || !(await canAccessSite(req, siteId))) return null;
  if (await canManageSite(req, siteId)) return "owner";
  return storage.getUserSiteRole(userId, siteId);
}

function roleRank(role: string | null): number {
  if (role === "owner") return 3;
  if (role === "manager") return 2;
  if (role === "operator") return 1;
  return 0;
}

async function requireSiteRole(req: any, res: any, siteId: number, allowed: string[]): Promise<boolean> {
  const role = await effectiveSiteRole(req, siteId);
  const minimumRank = Math.min(...allowed.map(roleRank));
  if (role === "custom" && req.customTeamSite === siteId && allowed.includes("manager")) return true;
  if (roleRank(role) < minimumRank) {
    res.status(403).json({ message: "Insufficient permissions" });
    return false;
  }
  return true;
}

async function requireResourceRole(
  req: any,
  res: any,
  getSiteId: () => Promise<number | null | undefined>,
  allowed: string[],
): Promise<boolean> {
  const siteId = await getSiteId();
  if (siteId == null) {
    res.status(404).json({ message: "Resource not found" });
    return false;
  }
  return requireSiteRole(req, res, siteId, allowed);
}

async function actorEmployee(req: any, siteId: number) {
  const userId = (req.session as any)?.userId as string | undefined;
  if (!userId) return null;
  return storage.getOrCreateActorEmployee(userId, siteId);
}

async function trackEmployeeActivity(req: any, data: {
  siteId: number;
  actionType: string;
  orderId?: number | null;
  amount?: string | number | null;
  weightKg?: string | number | null;
  metadata?: Record<string, any>;
}) {
  const employee = await actorEmployee(req, data.siteId);
  if (!employee) return;
  await storage.createEmployeeActivity({
    employeeId: employee.id,
    actorUserId: (req.session as any).userId,
    siteId: data.siteId,
    actionType: data.actionType,
    orderId: data.orderId ?? null,
    amount: data.amount == null ? null : String(data.amount),
    weightKg: data.weightKg == null ? null : String(data.weightKg),
    metadata: data.metadata ?? {},
  } as any);
}

async function canManageSite(req: any, siteId: number): Promise<boolean> {
  const userId = (req.session as any).userId;
  if ((req as any).saas && !["GET", "HEAD"].includes(req.method) && !(req as any).saas.activeSiteIds.includes(siteId)) return false;
  const org = await storage.getOrganisationByOwner(userId);
  const site = await storage.getSite(siteId);
  return !!org && !!site && site.organisationId === org.id;
}

async function requireOwnerOrganisation(req: any, res: any) {
  const userId = (req.session as any).userId;
  const org = await storage.getOrganisationByOwner(userId);
  if (!org) {
    res.status(403).json({ message: "Only organisation owners can access this resource" });
    return null;
  }
  return org;
}

async function effectiveSettingsOwnerId(req: any): Promise<string> {
  const userId = (req.session as any).userId as string;
  const { db } = await import("./db");
  const { users } = await import("@shared/models/auth");
  const { organisations } = await import("@shared/schema");
  const { eq } = await import("drizzle-orm");
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (user?.organisationId) {
    const [org] = await db.select().from(organisations).where(eq(organisations.id, user.organisationId)).limit(1);
    return org?.ownerId || userId;
  }
  return userId;
}

async function effectivePlanSlug(req: any, ownerId?: string): Promise<string> {
  if (req.saas) return req.saas.plan;
  const subscription = await storage.getUserSubscription(ownerId ?? await effectiveSettingsOwnerId(req));
  return subscription?.plan?.slug ?? "starter";
}

export async function registerRoutes(httpServer: Server, app: Express): Promise<Server> {
  await setupAuth(app);
  registerAuthRoutes(app);
  const push = await configuredAgencyPush(db);
  if (push) httpServer.once("close", push.start());
  registerStorefrontRoutes(app, {
    push,
    service: new StorefrontService(db, refreshCustomerAnalyticsFromHistory, push), auth: isAuthenticated,
    enabled: () => process.env.XPRESSPRO_STOREFRONT_ENABLED === "true",
    limit: rateLimit({ name: "storefront", windowMs: 60_000, max: 90 }),
    actor: async req => {
      const siteId = resolveWriteSiteId(req);
      if (!siteId) throw new StorefrontError(400, "Sélectionnez une agence pour ouvrir sa boutique.");
      const role = await effectiveSiteRole(req, siteId);
      if (role !== "owner" && role !== "manager" && !(role === "custom" && (req as any).customTeamSite === siteId)) throw new StorefrontError(403, "Accès réservé au propriétaire ou au responsable de cette agence.");
      return { siteId, organisationId: Number((req as any).organisationId), userId: (req.session as any).userId };
    },
  });
  registerCashbookRoutes(app, { db: pool, auth: isAuthenticated, siteIds: orgScopedSites, role: effectiveSiteRole });
  const treasuryTransaction: TreasuryTransaction = async work => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN ISOLATION LEVEL READ COMMITTED");
        const result = await work(client);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    };
  registerPurchaseRoutes(app, {
    db: pool, auth: isAuthenticated, role: effectiveSiteRole, transaction: treasuryTransaction,
    reports: async req => ["pro", "business", "enterprise"].includes(await effectivePlanSlug(req)),
  });
  registerCashControl(app, {
    auth:isAuthenticated, siteIds:orgScopedSites, role:effectiveSiteRole, transaction:treasuryTransaction,
    reports:async req => ["pro","business","enterprise"].includes(await effectivePlanSlug(req)),
  });
  registerSiteTreasuryRoutes(app, {
    db: pool, auth: isAuthenticated, siteIds: orgScopedSites,
    organisationId: req => Number((req as any).organisationId),
    actor: req => (req.session as any)?.userId, role: effectiveSiteRole,
    transaction: treasuryTransaction,
  });
  registerSiteInvestmentRoutes(app, {
    db: pool, auth: isAuthenticated, siteIds: orgScopedSites,
    organisationId: req => Number((req as any).organisationId), role: effectiveSiteRole,
  });
  registerConsultingPurchasesAdmin(app, requirePlatformAdmin, pool);
  const consultingMode = courseMode();
  if (consultingMode) {
    app.use("/api/platform-admin/consulting-promos", requirePlatformAdmin,
      rateLimit({ name: "consulting-promo-admin", windowMs: 60_000, max: 40, key: req => req.session.userId, keyOnly: true }));
    registerConsultingPromosAdmin(app, requirePlatformAdmin, pool, consultingMode, salesSameOrigin);
  }
  registerLaunchAdmin(app, requirePlatformAdmin, pool);
  registerConsultingPilot(app, isAuthenticated, pool, undefined,
    rateLimit({ name: "consulting-promo-quote", windowMs: 60_000, max: 20, key: req => req.session.userId, keyOnly: true }));
  registerTrainingRoutes(app, isAuthenticated, undefined, requirePlatformAdmin, async req => !!(await new AmbassadorAccess().principal((req.session as any).userId)));
  registerCustomerFollowUpRoutes(app,isAuthenticated,new CustomerFollowUps(pool),effectivePlanSlug);
  registerSaasRoutes(app);
  registerPawapayNotificationReceivers(app);
  registerLegalRoutes(app);
  registerCalculatorRoutes(app);
  registerDiagnosticRoutes(app);
  registerRentabiliteRoutes(app);
  registerMembershipRoutes(app, effectivePlanSlug);
  registerGarmentReturnRoutes(app);
  registerInventoryRoutes(app);
  registerProductionMargins(app, { auth: isAuthenticated, role: effectiveSiteRole, transaction: treasuryTransaction, zone: financialZone });
  registerCycleDosing(app, { auth: isAuthenticated, role: effectiveSiteRole, transaction: treasuryTransaction });
  registerDailySiteReportRoutes(app);
  registerSubscriptionDashboardRoutes(app);
  registerSubscriptionNotificationRoutes(app);
  registerPlatformAdminRoutes(app);
  registerPlatformTeamAccess(app, requirePlatformAdmin);
  registerAcquisitionRoutes(app, requirePlatformAdmin);
  registerSalesRoutes(app, requirePlatformAdmin);
  registerSalesPortalRoutes(app, requirePlatformAdmin);
  registerAmbassadorRoutes(app, requirePlatformAdmin, isAuthenticated);
  registerPromoRoutes(app, requirePlatformAdmin, isAuthenticated);
  registerPawapaySandboxCallback(app);
  registerPawapaySandboxCheckoutRoutes(app);
  startTemporalIntelligenceJob();

  app.get("/api/public/stats", async (_req, res) => {
    try {
      const stats = await storage.getPublicStats();
      res.json(stats);
    } catch {
      res.json({ totalOrders: 0, totalCustomers: 0, totalTransactions: 0, totalLaundries: 0, totalGarments: 0, totalCountries: 0 });
    }
  });

  const VALID_PIPELINE_STATUSES = ["received", "sorting", "washing", "drying", "ironing", "packaging", "ready", "delivered"];
  const NON_PAYABLE_ORDER_STATUSES = new Set(["cancelled", "canceled", "cancellation_requested"]);
  const garmentReturnUpdateSchema = z.object({
    returnStage: z.enum(["sorting", "washing", "stain_treatment", "drying", "ironing", "packaging", "quality_check"]),
    returnNotes: z.string().trim().max(1000).optional().default(""),
  }).strict();
  const cancellationRequestSchema = z.object({ reason: z.string().trim().min(1).max(500) }).strict();
  const cancellationReviewSchema = z.object({ requestedAt: z.string().datetime().optional() }).strict();
  const cancellationRejectionSchema = cancellationReviewSchema.extend({ note: z.string().trim().max(500).optional().default("") });
  const orderDraftSchema = z.object({
    currentStep: z.number().int().min(1).max(5),
    payload: z.record(z.string(), z.unknown()),
  }).strict();

  app.get("/api/order-drafts/current", isAuthenticated, async (req: any, res) => {
    const siteId = requireWriteSite(req, res);
    if (siteId === null) return;
    const userId = (req.session as any).userId as string;
    const [draft] = await db.select().from(orderDrafts)
      .where(and(eq(orderDrafts.userId, userId), eq(orderDrafts.siteId, siteId)))
      .orderBy(desc(orderDrafts.updatedAt)).limit(1);
    res.json(draft ?? null);
  });

  app.put("/api/order-drafts/current", isAuthenticated, async (req: any, res) => {
    const siteId = requireWriteSite(req, res);
    if (siteId === null) return;
    const parsed = orderDraftSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid order draft", issues: parsed.error.issues });
    const userId = (req.session as any).userId as string;
    const [existing] = await db.select().from(orderDrafts)
      .where(and(eq(orderDrafts.userId, userId), eq(orderDrafts.siteId, siteId)))
      .orderBy(desc(orderDrafts.updatedAt)).limit(1);
    const values = { currentStep: parsed.data.currentStep, payload: parsed.data.payload, updatedAt: new Date() };
    const [draft] = existing
      ? await db.update(orderDrafts).set(values).where(eq(orderDrafts.id, existing.id)).returning()
      : await db.insert(orderDrafts).values({ ...values, siteId, userId }).returning();
    res.json(draft);
  });

  app.delete("/api/order-drafts/current", isAuthenticated, async (req: any, res) => {
    const siteId = requireWriteSite(req, res);
    if (siteId === null) return;
    const userId = (req.session as any).userId as string;
    await db.delete(orderDrafts).where(and(eq(orderDrafts.userId, userId), eq(orderDrafts.siteId, siteId)));
    res.status(204).end();
  });

  app.get(api.customers.list.path, isAuthenticated, async (req: any, res) => {
    if (req.query.view === "directory") {
      const directory = await storage.getCustomerDirectory(orgScopedSites(req));
      return res.set("Cache-Control", "private, no-store").json(directory);
    }
    const customers = await storage.getCustomersBySite(orgScopedSites(req));
    res.json(customers);
  });

  app.get(api.customers.get.path, isAuthenticated, async (req, res) => {
    const customer = await storage.getCustomer(Number(req.params.id));
    if (!customer) return res.status(404).json({ message: "Customer not found" });
    if (!(await canAccessCustomer(req, customer.id))) return res.status(403).json({ message: "Forbidden" });
    res.json(customer);
  });

  app.post(api.customers.create.path, isAuthenticated, async (req: any, res) => {
    try {
      const siteId = requireWriteSite(req, res);
      if (siteId === null) return;
      const input = api.customers.create.input.parse(req.body);
      if (input.referredByCustomerId != null) {
        const referrer = await storage.getCustomer(input.referredByCustomerId);
        if (!referrer || referrer.siteId !== siteId) {
          return res.status(400).json({ message: "Referrer must belong to the selected site", field: "referredByCustomerId" });
        }
      }
      const customer = await storage.createCustomer({ ...input, siteId });
      res.status(201).json(customer);
    } catch (err) {
      if (err instanceof z.ZodError) return res.status(400).json({ message: err.issues[0].message, field: err.issues[0].path.join('.') });
      throw err;
    }
  });

  app.patch(api.customers.update.path, isAuthenticated, async (req, res) => {
    const input = api.customers.update.input.parse(req.body);
    const existing = await storage.getCustomer(Number(req.params.id));
    if (!existing) return res.status(404).json({ message: "Customer not found" });
    if (!(await canAccessCustomer(req, existing.id))) return res.status(403).json({ message: "Forbidden" });
    if (input.referredByCustomerId != null) {
      if (input.referredByCustomerId === existing.id) {
        return res.status(400).json({ message: "A customer cannot refer themselves", field: "referredByCustomerId" });
      }
      const referrer = await storage.getCustomer(input.referredByCustomerId);
      if (!referrer || referrer.siteId !== existing.siteId) {
        return res.status(400).json({ message: "Referrer must belong to the same site", field: "referredByCustomerId" });
      }
    }
    const updated = await storage.updateCustomer(Number(req.params.id), { ...input, siteId: existing.siteId });
    if (!updated) return res.status(404).json({ message: "Customer not found" });
    res.json(updated);
  });

  app.get("/api/customers/:id/orders", isAuthenticated, async (req, res) => {
    const customer = await storage.getCustomer(Number(req.params.id));
    if (!customer) return res.status(404).json({ message: "Customer not found" });
    if (!(await canAccessCustomer(req, customer.id))) return res.status(403).json({ message: "Forbidden" });
    const customerOrders = await storage.getCustomerOrders(Number(req.params.id));
    res.json((req as any).customTeamSite ? customerOrders.filter(order => order.siteId === (req as any).customTeamSite) : customerOrders);
  });

  app.get("/api/transport-rates", isAuthenticated, async (req: any, res) => {
    const siteId = requireWriteSite(req, res);
    if (siteId == null) return;
    const [rates] = await db.select().from(siteTransportRates).where(eq(siteTransportRates.siteId,siteId));
    res.json(rates ?? {siteId, revision:0, config:defaultTransport});
  });
  app.put("/api/transport-rates", isAuthenticated, async (req: any, res) => {
    const siteId = requireWriteSite(req, res);
    if (siteId == null || !(await requireSiteRole(req,res,siteId,["owner","manager"]))) return;
    const data = z.object({siteId:z.literal(siteId),revision:z.number().int().nonnegative(),config:transportSchema}).safeParse(req.body);
    if (!data.success) return res.status(400).json({message:"Vérifiez les zones et les tarifs de l’agence."});
    const { revision, config } = data.data;
    const [updated] = revision
      ? await db.update(siteTransportRates).set({config,revision:revision+1})
          .where(and(eq(siteTransportRates.siteId,siteId),eq(siteTransportRates.revision,revision))).returning()
      : await db.insert(siteTransportRates).values({siteId,config}).onConflictDoNothing().returning();
    if (!updated) return res.status(409).json({message:"Grille modifiée. Rechargez les tarifs avant de réessayer."});
    res.json(updated);
  });

  app.get(api.services.list.path, isAuthenticated, async (req: any, res) => {
    const organisationId = Number(req.organisationId);
    if (!Number.isInteger(organisationId)) {
      return res.status(400).json({ message: "Invalid organisation" });
    }
    // Services form one shared catalogue across every site in an organisation.
    let svcList = await storage.getServicesByOrganisation(organisationId);
    const writeSiteId = resolveWriteSiteId(req);
    // Auto-seed defaults once for a brand-new organisation.
    if (svcList.length === 0 && writeSiteId != null && !req.customTeamSite) {
      await storage.createService({ name: "Lavage & Repassage", unit: "kg", price: "15.00", category: "washing", description: "Service de lavage et repassage standard", imageUrl: "", active: true, siteId: writeSiteId } as any);
      await storage.createService({ name: "Nettoyage à sec (Costume)", unit: "piece", price: "150.00", category: "dry_cleaning", description: "Nettoyage à sec professionnel pour costumes", imageUrl: "", active: true, siteId: writeSiteId } as any);
      await storage.createService({ name: "Repassage (Chemise)", unit: "piece", price: "25.00", category: "ironing", description: "Repassage à la vapeur", imageUrl: "", active: true, siteId: writeSiteId } as any);
      svcList = await storage.getServicesByOrganisation(organisationId);
    }
    res.json(svcList);
  });

  // Persist only explicitly changed links. Never replace a plan's other services.
  async function writeCatalog(req:any,res:any,input:typeof serviceTable.$inferInsert | Partial<typeof serviceTable.$inferInsert>,siteId:number,id?:number){
    const links=z.array(z.object({id:z.number().int().positive(),included:z.boolean()})).max(200).safeParse(req.body.planChanges??[]);
    if (!links.success) return res.status(400).json({message:"Invalid plans"});
    const organisationId=Number(req.organisationId);
    if(links.data.length){
      if(req.customTeamSite || (req.saas&&!hasSaasFeature(req.saas.plan,"memberships")))return res.sendStatus(403);
      if(!(await requirePlanManager(req,res,organisationId)))return;
    }
    const values={...input,siteId};
    if((values.price!=null&&(!Number.isFinite(Number(values.price))||Number(values.price)<0))||
       (values.minimumCharge!=null&&Number(values.minimumCharge)<0)||
       (values.expressSurcharge!=null&&(Number(values.expressSurcharge)<0||Number(values.expressSurcharge)>100)))
      return res.status(400).json({message:"Invalid rate"});
    try{
      const saved=await db.transaction(async tx=>{
        const [service]=id?await tx.update(serviceTable).set(values)
          .where(and(eq(serviceTable.id,id),eq(serviceTable.siteId,siteId))).returning():
          await tx.insert(serviceTable).values(values as typeof serviceTable.$inferInsert).returning();
        if(!service)throw new IntakeError("Service indisponible.");
        for(const change of links.data){
          const [plan]=await tx.select().from(subscriptionPlans).where(and(eq(subscriptionPlans.id,change.id),
            eq(subscriptionPlans.organisationId,organisationId))).for("update");
          if(!plan||plan.deletedAt)throw new IntakeError("Forfait indisponible.");
          if(change.included)await tx.insert(subscriptionPlanServices).values({serviceId:service.id,subscriptionPlanId:change.id}).onConflictDoNothing();
          else await tx.delete(subscriptionPlanServices).where(and(eq(subscriptionPlanServices.serviceId,service.id),
            eq(subscriptionPlanServices.subscriptionPlanId,change.id)));
        }
        return service;
      });
      return res.status(id?200:201).json(saved);
    }catch(e){
      if(e instanceof IntakeError)return res.status(409).json({message:e.message});
      throw e;
    }
  }

  app.post(api.services.create.path, isAuthenticated, async (req: any, res) => {
    const siteId = requireWriteSite(req, res);
    if (siteId === null) return;
    if (!(await requireSiteRole(req, res, siteId, ["owner", "manager"]))) return;
    const parsed = api.services.create.input.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Invalid service data", errors: parsed.error.flatten() });
    }
    return writeCatalog(req,res,parsed.data,siteId);
  });

  app.patch(api.services.update.path, isAuthenticated, async (req: any, res) => {
    const service = await storage.getService(Number(req.params.id));
    if (!service) return res.status(404).json({ message: "Service not found" });
    if (service.siteId == null || !(await requireSiteRole(req, res, service.siteId, ["owner", "manager"]))) return;
    const input = api.services.update.input.parse(req.body);
    return writeCatalog(req,res,input,service.siteId,service.id);
  });

  app.delete(api.services.delete.path, isAuthenticated, async (req, res) => {
    const service = await storage.getService(Number(req.params.id));
    if (!service) return res.status(404).json({ message: "Service not found" });
    if (service.siteId == null || !(await requireSiteRole(req, res, service.siteId, ["owner", "manager"]))) return;
    const deleted = await storage.deleteService(Number(req.params.id));
    if (!deleted) return res.status(404).json({ message: "Service not found" });
    res.json({ success: true });
  });

  app.get("/api/orders/pending-cancellations/count", isAuthenticated, async (req, res) => {
    const siteIds = managementSites(req);
    if (!siteIds.length) return res.status(403).json({ message: "Forbidden" });
    const [result] = await db.select({ count: count() }).from(orders)
      .where(and(inArray(orders.siteId, siteIds), eq(orders.status, "cancellation_requested")));
    res.json(result);
  });

  app.get("/api/orders/pending-cancellations", isAuthenticated, async (req: any, res) => {
    const siteIds = managementSites(req);
    if (!siteIds.length) return res.status(403).json({ message: "Forbidden" });
    const pending = await storage.getPendingCancellations(siteIds);
    res.json(await cancellationActors(pending,siteIds));
  });

  app.get("/api/workshop", isAuthenticated, async (req: any, res) => {
    const site = resolveWriteSiteId(req);
    if (!site || site !== Number(req.query.site) || !scopedSites(req).includes(site)) return res.sendStatus(403);
    const role = await effectiveSiteRole(req, site);
    if (!role || !["owner","manager","operator","custom"].includes(role)) return res.sendStatus(403);
    const team = !req.customTeamSite && (!req.saas || hasSaasFeature(req.saas.plan, "team"));
    const canAssign = team && managementSites(req).includes(site) && (!req.saas || req.saas.activeSiteIds.includes(site));
    const board = await workshopRows(pool, site, req.session.userId, team, canAssign);
    res.set("Cache-Control", "private, no-store").json(board);
  });

  app.post("/api/workshop/assignments", isAuthenticated, async (req: any, res) => {
    const parsed = assignmentSchema.safeParse(req.body);
    if (!parsed.success) return res.sendStatus(400);
    const site = resolveWriteSiteId(req);
    if (!site || site !== parsed.data.siteId || req.customTeamSite || !managementSites(req).includes(site)
        || (req.saas && (!req.saas.activeSiteIds.includes(site) || !hasSaasFeature(req.saas.plan,"team")))) {
      return res.sendStatus(403);
    }
    try {
      res.json(await assignOrders(pool, req.session.userId, parsed.data));
    } catch (error) {
      if (error instanceof AssignmentConflict) return res.status(409).json({code:"ASSIGNMENT_CHANGED"});
      throw error;
    }
  });

  const notifications = async (req: any, res: any) => {
    res.set("Cache-Control", "private, no-store");
    const site = resolveWriteSiteId(req);
    if (!site || !scopedSites(req).includes(site) || site !== Number(req.query.site)) return res.sendStatus(409);
    const role = await effectiveSiteRole(req, site);
    if (!role || !["owner","manager","operator","custom"].includes(role)
        || (role === "custom" && req.customTeamSite !== site)) return res.sendStatus(403);
    const active = !req.saas || req.saas.activeSiteIds.includes(site);
    const rights = notificationRights(role,req.teamProfile,await effectivePlanSlug(req),
      managementSites(req).includes(site),active);
    if (!rights.orders && !rights.follow) return res.sendStatus(403);
    const scope = {site,org:Number(req.organisationId),zone:reportingTimeZone(req),rights,now:new Date()};
    const storefront = process.env.XPRESSPRO_STOREFRONT_ENABLED === "true" && rights.manage;
    const automationView=req.route.path==="/api/automations";
    if (automationView && !active) return res.sendStatus(403);
    if (automationView) scope.zone=await financialZone(req,[site]);
    const policy=await readPolicy(pool,scope,storefront);
    if(automationView && req.method==="PUT"){
      const status=await saveRule(pool,scope,policy,req.userId,req.body);
      return res.sendStatus(status);
    }
    scope.zone=policy.zone;
    const {feed,failures}=await evaluateAutomations(pool,scope,policy,storefront,
      () => shopAlerts(db,site,scope.org,storefront), cancellationActors);
    if(req.method==="GET"&&active&&!policy.missing){
      try{await recordRuns(pool,scope,policy,feed.items,failures)}
      catch(e){ console.error("[automations] journal unavailable",(e as any).code);policy.missing=true;policy.canEdit=false }
    }
    if(automationView){
      const page=await automationPage(pool,scope,policy,feed.items,failures);
      if(page.canEdit) page.background=await automationHealth(pool,site);
      return res.json(page);
    }
    if (req.method === "POST") {
      if (feed.unavailable) return res.sendStatus(503);
      const code = await applyAction(pool,site,req.userId,feed.items,req.body,scope.now);
      return res.sendStatus(code);
    }
    return res.json(feed);
  };
  app.get("/api/automations",isAuthenticated,notifications);
  app.put("/api/automations",isAuthenticated,notifications);
  app.get("/api/notifications",isAuthenticated,notifications);
  app.post("/api/notifications",isAuthenticated,notifications);

  app.get("/api/orders/agency-alerts", isAuthenticated, async (req: any, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    const siteId = resolveWriteSiteId(req);
    if (!siteId || !scopedSites(req).includes(siteId) || siteId !== Number(req.query.site)) {
      return res.status(409).json({ message: "Sélectionnez une agence pour afficher ses alertes." });
    }
    const role = await effectiveSiteRole(req, siteId);
    if (!role || !["owner", "manager", "operator", "custom"].includes(role)) return res.sendStatus(403);
    const storefront = process.env.XPRESSPRO_STOREFRONT_ENABLED === "true" && (role === "owner" || role === "manager");
    res.json(await readAgencyAlerts(db, siteId, Number(req.organisationId), storefront, reportingTimeZone(req)));
  });

  app.get(api.orders.list.path, isAuthenticated, async (req: any, res) => {
    if (req.query.view === "page") {
      const parsed = pageFilters.safeParse(req.query);
      if (!parsed.success) return res.status(400).json({ message: "Invalid order filters" });
      const siteIds = scopedSites(req);
      const managed = managementSites(req).filter(id => !req.saas || req.saas.activeSiteIds.includes(id));
      const page = await readOrderPage(pool, siteIds, managed, parsed.data,
        req.customTeamSite ? req.teamProfile : undefined);
      const items = await cancellationActors(page.items, managed);
      return res.set("Cache-Control", "private, no-store").json({...page, items});
    }
    const orders = req.query.view === "recent"
      ? await storage.getRecentOrders(scopedSites(req))
      : await storage.getOrdersBySite(scopedSites(req));
    res.json(req.customTeamSite ? orders.map(order => projectTeamOrder(order, req.teamProfile))
      : await cancellationActors(orders,managementSites(req)));
  });

  app.get(api.orders.get.path, isAuthenticated, async (req, res) => {
    const order = await storage.getOrder(Number(req.params.id));
    if (!order) return res.status(404).json({ message: "Order not found" });
    if (order.siteId == null || !(await canAccessSite(req, order.siteId))) {
      if (order.siteId != null && (req as any).assignedStaffSiteIds && !(req as any).assignedStaffSiteIds.includes(order.siteId)) {
        return res.status(403).json({ code: "AGENCY_ACCESS_REVOKED", message: "Vous n’avez plus accès à cette agence" });
      }
      return res.status(403).json({ message: "Forbidden" });
    }
    const custom = (req as any).customTeamSite;
    const profile = (req as any).teamProfile;
    const role = custom ? "custom" : await effectiveSiteRole(req, order.siteId);
    const withMachines = custom ? permits(profile, "machines") : role === "owner" || role === "manager";
    const [details] = custom ? [projectTeamOrder(order, profile)]
      : await cancellationActors([order],managementSites(req,[order.siteId]));
    res.json(withMachines
      ? { ...details, machineHistory: await storage.getOrderMachineHistory(order.id, order.siteId) }
      : details);
  });

  app.post(api.orders.create.path, isAuthenticated, async (req, res) => {
    try {
      const siteId = requireWriteSite(req, res);
      if (siteId === null) return;
      const input = api.orders.create.input.parse(req.body);
      const { items, garmentItems: garments, machineUsages, pickupTime, ...orderData } = input;
      if (pickupTime && !input.intake) return res.status(400).json({message:"Pickup time requires order intake"});
      const timeZone = await financialZone(req, [siteId]);
      const customer = await storage.getCustomer(orderData.customerId);
      if (!customer) return res.status(400).json({ message: "Customer not found" });
      if (!(await canAccessCustomer(req, customer.id))) {
        return res.status(403).json({ message: "Customer does not belong to this organisation" });
      }
      if (input.intake) {
        const organisationId = Number((req as any).organisationId);
        const employee = await actorEmployee(req, siteId);
        await ensureOrderItemQuantitySupportsDecimals();
        const result = await db.transaction(async tx => {
          const saved = await saveIntake(tx,input,{organisationId, siteId, timeZone, employeeId:employee?.id ?? null, userId:(req.session as any).userId});
          await refreshCustomerAnalyticsFromHistory(saved.order.customerId,tx);
          return saved;
        });
        if (result.usage) await notifyIntakeUsage(organisationId,result.usage);
        return res.status(201).json((req as any).customTeamSite ? projectTeamOrder(result.order,(req as any).teamProfile) : result.order);
      }
      let subtotal = "0";
      for (const item of items) {
        const service = await storage.getService(item.serviceId);
        if (!service) return res.status(400).json({ message: `Service ${item.serviceId} not found` });
        if (!(await canAccessService(req, service.id))) {
          return res.status(403).json({ message: `Service ${item.serviceId} does not belong to this organisation` });
        }
        const quantity = normalizeDecimalInput(item.quantity);
        if (service.unit !== "kg" && !isIntegerDecimal(quantity)) {
          return res.status(400).json({ message: "La quantité doit être entière pour un service facturé à la pièce" });
        }
        item.quantity = quantity as any;
        subtotal = addDecimals(subtotal, multiplyDecimal(service.price, quantity));
      }
      const discountPct = Number(orderData.discountPct || 0);
      const requestedDiscountAmount = normalizeDecimalInput(orderData.discount || "0");
      const discountAmount = discountPct > 0
        ? multiplyDecimal(subtotal, String(discountPct / 100))
        : requestedDiscountAmount;
      if (compareDecimals(discountAmount, "0") < 0 || compareDecimals(discountAmount, subtotal) > 0) {
        return res.status(400).json({ message: "Discount must be between zero and the order subtotal" });
      }
      const pickupCostAmount = normalizeDecimalInput(orderData.pickupCost || "0");
      const advanceAmount = normalizeDecimalInput(orderData.advancePayment || "0");
      const calculatedTotal = addDecimals(subtotal, multiplyDecimal(discountAmount, "-1"), pickupCostAmount);
      const totalAmount = compareDecimals(calculatedTotal, "0") < 0 ? "0" : calculatedTotal;
      const initialPaymentStatus = compareDecimals(advanceAmount, totalAmount) >= 0 ? "paid" : compareDecimals(advanceAmount, "0") > 0 ? "partial" : "unpaid";
      const employee = await actorEmployee(req, siteId);
      const orderDataToSave = {
        ...orderData,
        createdByEmployeeId: employee?.id ?? null,
        status: "received",
        totalAmount,
        originalPrice: subtotal,
        discountPct: discountPct.toString(),
        discountAmount,
        discount: discountAmount,
        pickupCost: pickupCostAmount,
        paymentStatus: initialPaymentStatus,
        entryDate: orderData.entryDate && z.iso.date().safeParse(orderData.entryDate).success
          ? depositDate(orderData.entryDate, timeZone).entryDate : orderData.entryDate ? new Date(orderData.entryDate) : new Date(),
        pickupDate: orderData.pickupDate ? new Date(orderData.pickupDate) : null,
        siteId,
      };
      const activities = [{
        actionType: "order_created",
        amount: totalAmount,
        weightKg: items.reduce((sum, item) => addDecimals(sum, item.quantity), "0"),
        metadata: { itemCount: items.length, garmentCount: garments?.length ?? 0 },
      }, ...(compareDecimals(discountAmount, "0") > 0 ? [{
        actionType: "discount_applied",
        amount: discountAmount,
        metadata: { subtotal, totalAmount },
      }] : []), ...(compareDecimals(advanceAmount, "0") > 0 ? [{
        actionType: "payment_collected",
        amount: advanceAmount,
        metadata: { method: orderData.advancePaymentMethod || "Cash", isAdvance: true },
      }] : [])];
      const order = await storage.createOrder(orderDataToSave, items, garments, {
        actorUserId: (req.session as any).userId,
        employeeId: employee?.id ?? null,
        activities,
        machineUsages,
        initialPayment: compareDecimals(advanceAmount, "0") > 0 ? {
          collectedByEmployeeId: employee?.id ?? null,
          amount: advanceAmount.toString(),
          method: orderData.advancePaymentMethod || "Cash",
          date: orderDataToSave.entryDate,
          isAdvance: true,
        } : undefined,
      });
      res.status(201).json(order);
    } catch (err) {
      if (err instanceof IntakeError || err instanceof MachineUnavailable) return res.status(409).json({message:err.message});
      if (err instanceof z.ZodError) return res.status(400).json({ message: err.issues[0].message, field: err.issues[0].path.join('.') });
      throw err;
    }
  });

  const controlledOrderEditSchema = z.object({
    customerId: z.coerce.number().int().positive(),
    entryDate: z.coerce.date(),
    pickupDate: z.coerce.date().nullable(),
    pickupTime: z.string().regex(clockPattern).nullable().optional(),
    entryDay: z.iso.date().optional(),
    discount: z.coerce.number().min(0).max(1_000_000_000).default(0),
    discountPct: z.coerce.number().min(0).max(100),
    reason: z.string().trim().max(500).optional(),
    items: z.array(z.object({
      serviceId: z.coerce.number().int().positive(),
      quantity: z.coerce.number().positive().max(100000),
    })).min(1),
    garments: z.array(z.object({
      itemName: z.string().trim().min(1).max(200),
      quantity: z.coerce.number().int().positive().max(10000),
      lot:z.number().int().positive().optional(),
      textileReserve: z.string().trim().max(500).optional().nullable(),
      color: z.string().trim().max(40).optional().nullable(),
    })).max(500),
  });

  app.get("/api/orders/:id/correction-eligibility", isAuthenticated, async (req: any, res) => {
    const order = await storage.getOrder(Number(req.params.id));
    if (!order?.siteId) return res.status(404).json({ message: "Order not found" });
    if (!(await requireSiteRole(req, res, order.siteId, ["owner", "manager"]))) return;
    try {
      res.json(await getOrderCorrectionEligibility(order.id, order.siteId));
    } catch (error) {
      if (error instanceof OrderCorrectionError) return res.status(error.statusCode).json({ message: error.message });
      const reference = `OC-${Date.now().toString(36).toUpperCase()}`;
      console.error(`[${reference}] Order correction eligibility failed`, error);
      return res.status(500).json({ message: `Unable to verify order correction. Reference: ${reference}` });
    }
  });

  app.patch("/api/orders/:id/correct", isAuthenticated, async (req: any, res) => {
    const order = await storage.getOrder(Number(req.params.id));
    if (!order?.siteId) return res.status(404).json({ message: "Order not found" });
    const correctionRole = await effectiveSiteRole(req, order.siteId);
    if (roleRank(correctionRole) < roleRank("manager")) {
      return res.status(403).json({ message: "Insufficient permissions" });
    }
    try {
      const parsedInput = controlledOrderEditSchema.parse(req.body);
      const zone = order.intake?.timeZone || await financialZone(req, [order.siteId]);
      const editedDay = parsedInput.entryDay ? depositDate(parsedInput.entryDay, zone) : null;
      if (parsedInput.pickupTime && (!parsedInput.pickupDate || !order.intake || order.intake.trips.some(t=>t.kind==="delivery")))
        return res.status(400).json({message:"Invalid pickup time"});
      const input = {
        ...parsedInput,
        ...(editedDay ? {entryDate:editedDay.entryDate, entryDayOnly:parsedInput.entryDay, timeZone:zone} : {}),
        reason: correctionRole === "owner"
          ? parsedInput.reason?.trim() || "Owner correction"
          : parsedInput.reason?.trim() || "",
      };
      if (correctionRole !== "owner" && input.reason.length < 5) {
        return res.status(400).json({ message: "A correction reason is required" });
      }
      const result = await editOrderControlled(
        order.id,
        order.siteId,
        (req.session as any)?.userId ?? null,
        input,
      );
      await trackEmployeeActivity(req, {
        siteId: order.siteId,
        actionType: "order_corrected",
        orderId: order.id,
        metadata: { reason: input.reason },
      });
      res.json(result);
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ message: error.issues[0].message });
      if (error instanceof OrderCorrectionError) return res.status(error.statusCode).json({ message: error.message });
      throw error;
    }
  });

  app.post("/api/orders/:id/corrected-copy", isAuthenticated, async (req: any, res) => {
    const order = await storage.getOrder(Number(req.params.id));
    if (!order?.siteId) return res.status(404).json({ message: "Order not found" });
    const correctionRole = await effectiveSiteRole(req, order.siteId);
    if (roleRank(correctionRole) < roleRank("manager")) {
      return res.status(403).json({ message: "Insufficient permissions" });
    }
    try {
      const parsed = z.object({ reason: z.string().trim().max(500).optional() }).parse(req.body);
      const reason = correctionRole === "owner"
        ? parsed.reason?.trim() || "Owner correction"
        : parsed.reason?.trim() || "";
      if (correctionRole !== "owner" && reason.length < 5) {
        return res.status(400).json({ message: "A correction reason is required" });
      }
      const employee = await actorEmployee(req, order.siteId);
      const result = await createCorrectedOrderCopy(
        order.id,
        order.siteId,
        (req.session as any)?.userId ?? null,
        employee?.id ?? null,
        reason,
      );
      await trackEmployeeActivity(req, {
        siteId: order.siteId,
        actionType: "order_corrected",
        orderId: result.orderId,
        metadata: { reason, correctedFromOrderId: order.id },
      });
      res.status(201).json(result);
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ message: error.issues[0].message });
      if (error instanceof OrderCorrectionError) return res.status(error.statusCode).json({ message: error.message });
      throw error;
    }
  });

  app.patch(api.orders.updateStatus.path, isAuthenticated, async (req, res) => {
    const input = api.orders.updateStatus.input.parse(req.body);
    if (!VALID_PIPELINE_STATUSES.includes(input.status)) {
      return res.status(400).json({ message: `Invalid status. Must be one of: ${VALID_PIPELINE_STATUSES.join(", ")}` });
    }
    const userId = (req.session as any)?.userId || null;
    if (!(await canAccessOrder(req, Number(req.params.id)))) return res.status(403).json({ message: "Forbidden" });
    let updated;
    try {
      if (input.machineId) {
        const machine = await storage.getMachine(input.machineId);
        const ctx = req as any;
        if (!machine?.siteId || !scopedSites(req).includes(machine.siteId)
          || (!managementSites(req).includes(machine.siteId) && !permits(ctx.teamProfile,"machines",true))
          || (ctx.saas && !hasSaasFeature(ctx.saas.plan,"machines"))) return res.sendStatus(403);
      }
      updated = await storage.updateOrderStatus(Number(req.params.id), input.status, input.paymentStatus, userId,
        input.machineId ? {machineId:input.machineId, weightProcessed:String(input.weightProcessed || "0"),
          cycleDurationMinutes:input.cycleDurationMinutes || 0} : undefined);
    } catch (error) {
      if (error instanceof MachineUnavailable) return res.status(409).json({message:error.message});
      if (error instanceof GarmentVerificationError) return res.status(error.statusCode).json({ message: error.message });
      throw error;
    }
    if (!updated) return res.status(409).json({ message: "Order status cannot be changed" });
    if (updated.siteId != null) {
      const actionType = input.status === "delivered" ? "order_delivered" : "order_processed";
      await trackEmployeeActivity(req, {
        siteId: updated.siteId,
        actionType,
        orderId: updated.id,
        amount: updated.totalAmount,
        weightKg: input.weightProcessed ?? null,
        metadata: { status: input.status, paymentStatus: input.paymentStatus },
      });
      if (input.status === "delivered") {
        const site = await storage.getSite(updated.siteId);
        if (site) {
          await awardOrderPoints(updated.id, site.organisationId)
            .catch((error) => console.error("[Loyalty] Order points award failed", error));
          await awardReferralPoints(updated.id, site.organisationId)
            .catch((error) => console.error("[Loyalty] Referral points award failed", error));
        }
      }
    }
    res.json(updated);
  });

  app.get("/api/orders/:id/status-history", isAuthenticated, async (req, res) => {
    if (!(await canAccessOrder(req, Number(req.params.id)))) return res.status(403).json({ message: "Forbidden" });
    const history = await storage.getOrderStatusHistory(Number(req.params.id));
    res.json(history);
  });

  app.post("/api/workshop/:id/check-all", isAuthenticated, async (req:any,res) => {
    const orderId=Number(req.params.id);
    const parsed=checkAllSchema.safeParse(req.body);
    if (!parsed.success || !Number.isSafeInteger(orderId) || orderId<1) return res.sendStatus(400);
    const site=parsed.data.siteId;
    if (req.customTeamSite || !scopedSites(req).includes(site) ||
        (req.saas && !req.saas.activeSiteIds.includes(site)) ||
        !["owner","manager","operator"].includes(await effectiveSiteRole(req,site) || "")) return res.sendStatus(403);
    try {
      const employee=await actorEmployee(req,site);
      const changed=await storage.checkAllGarments(orderId,parsed.data,req.session.userId,employee?.id??null);
      return res.json({changed});
    } catch(error) {
      if(error instanceof GarmentVerificationError) return res.status(error.statusCode).json({message:error.message});
      throw error;
    }
  });

  app.patch("/api/garment-items/:id/verification", isAuthenticated, async (req, res) => {
    const parsed = z.object({ phase: z.enum(["quality", "handover"]), quantity: z.number().int().min(0), expectedQuantity:z.number().int().min(0).optional() }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid garment verification" });
    const item = await storage.getGarmentItem(Number(req.params.id));
    if (!item) return res.status(404).json({ message: "Garment not found" });
    if (!(await canAccessOrder(req, item.orderId))) return res.status(403).json({ message: "Forbidden" });
    try {
      const updated = await storage.updateGarmentVerification(item.id, parsed.data.phase, parsed.data.quantity, String((req.session as any)?.userId || "unknown"), parsed.data.expectedQuantity);
      const order = await storage.getOrder(item.orderId);
      if (order?.siteId != null) await trackEmployeeActivity(req, {
        siteId: order.siteId,
        actionType: parsed.data.phase === "quality" ? "garment_quality_checked" : "garment_handover_checked",
        orderId: item.orderId,
        metadata: { garmentItemId: item.id, previousQuantity: parsed.data.phase === "quality" ? item.qualityCheckedQuantity : item.handedOverQuantity, verifiedQuantity: parsed.data.quantity },
      });
      res.json(updated);
    } catch (error) {
      if (error instanceof GarmentVerificationError) return res.status(error.statusCode).json({ message: error.message });
      throw error;
    }
  });

  async function updateRework(req: any, res: any, issue?: z.infer<typeof garmentReturnUpdateSchema>) {
    const item = await storage.getGarmentItem(Number(req.params.id));
    if (!item) return res.status(404).json({message:"Garment item not found"});
    const order = await storage.getOrder(item.orderId);
    if (!order?.siteId || !await canAccessSite(req,order.siteId)) return res.sendStatus(403);
    try {
      const updated = issue
        ? await storage.markGarmentReturned(item.id,issue.returnStage,issue.returnNotes)
        : await storage.resolveGarmentReturn(item.id);
      if (!updated) return res.status(404).json({message:"Garment item not found"});
      await trackEmployeeActivity(req,{
        siteId:order.siteId, orderId:item.orderId,
        actionType:issue ? "garment_rework_requested" : "garment_rework_resolved",
        metadata:{garmentItemId:item.id, stage:updated.returnStage, notes:updated.returnNotes,
          previousQuality:item.qualityCheckedQuantity, previousHandover:item.handedOverQuantity}
      });
      res.json(updated);
    } catch(error) {
      if (error instanceof GarmentVerificationError) return res.status(error.statusCode).json({message:error.message});
      throw error;
    }
  }

  app.patch("/api/garment-items/:id/return", isAuthenticated, async (req, res) => {
    const parsed = garmentReturnUpdateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid garment return details" });
    return updateRework(req,res,parsed.data);
  });

  app.patch("/api/garment-items/:id/resolve", isAuthenticated, async (req, res) => {
    return updateRework(req,res);
  });

  // Verify the live site assignment and destination before preparing a WhatsApp handoff.
  // The client launches WhatsApp locally. This endpoint never sends a message.
  app.post("/api/orders/:id/whatsapp", isAuthenticated, async (req, res) => {
    const parsed = z.object({action:z.enum(["contactCustomer","sendInvoice"])}).strict().safeParse(req.body);
    if (!parsed.success) return res.sendStatus(400);
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) return res.sendStatus(400);
    const [order] = await db.select({customerId:orders.customerId,status:orders.status,phone:customerTable.phone})
      .from(orders).innerJoin(customerTable,eq(customerTable.id,orders.customerId))
      .where(and(eq(orders.id,id),inArray(orders.siteId,scopedSites(req)))).limit(1);
    if (!order) return res.sendStatus(403);
    if (["cancelled","canceled","cancellation_requested"].includes(order.status)) return res.sendStatus(409);
    const phone = orderWhatsAppPhone(order.phone);
    if (!phone) return res.sendStatus(422);
    res.set("Cache-Control","private, no-store").json({ phone, customerId:order.customerId, status:order.status });
  });

  app.post("/api/orders/:id/request-cancellation", isAuthenticated, async (req, res) => {
    const parsed = cancellationRequestSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "A valid reason is required" });
    const { reason } = parsed.data;
    const userId = (req.session as any)?.userId || "unknown";
    if (!(await canAccessOrder(req, Number(req.params.id)))) return res.status(403).json({ message: "Forbidden" });
    const updated = await storage.requestCancellation(Number(req.params.id), reason, userId);
    if (!updated) return res.status(409).json({ message: "Cancellation no longer available" });
    if (updated.siteId != null) {
      await trackEmployeeActivity(req, {
        siteId: updated.siteId,
        actionType: "order_cancellation_requested",
        orderId: updated.id,
        amount: updated.totalAmount,
        metadata: { reason, requested: true },
      });
    }
    res.json((req as any).customTeamSite ? {
      id: updated.id, status: updated.status, cancellationRequestedAt: updated.cancellationRequestedAt,
      cancellationReason: updated.cancellationReason,
    } : updated);
  });

  app.post("/api/orders/:id/approve-cancellation", isAuthenticated, async (req, res) => {
    const parsed = cancellationReviewSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ message: "Invalid cancellation request" });
    const userId = (req.session as any)?.userId || "unknown";
    const order = await storage.getOrder(Number(req.params.id));
    if (!order?.siteId || !(await canAccessSite(req, order.siteId)) || !(req as any).managedSiteIds?.includes(order.siteId)) {
      return res.status(403).json({ message: "Insufficient permissions" });
    }
    const orderId = Number(req.params.id);
    const cancellation = await db.transaction(async tx => {
      const [cancelled] = await tx.update(orders).set({
        status: "cancelled",
        cancelledAt: new Date(),
        cancellationReviewedBy: userId,
        cancellationReviewedAt: new Date(),
        updatedAt: new Date(),
      }).where(and(
        eq(orders.id, orderId), eq(orders.status, "cancellation_requested"),
        // JSON timestamps have millisecond precision. Legacy PostgreSQL values may have microseconds.
        parsed.data.requestedAt ? sql`date_trunc('milliseconds', ${orders.cancellationRequestedAt}) = ${parsed.data.requestedAt}::timestamp` : undefined,
      )).returning();
      if (!cancelled) return undefined;
      await tx.insert(orderStatusHistory).values({ orderId, status: "cancelled", changedBy: userId, notes: "Cancellation approved" });
      const [site] = await tx.select({ organisationId: sites.organisationId }).from(sites).where(eq(sites.id, cancelled.siteId!)).limit(1);
      if (!site) throw new Error("Order site organisation not found");
      await restoreSubscriptionUsageForCancelledOrder(tx, site.organisationId, orderId);
      await refreshCustomerAnalyticsFromHistory(cancelled.customerId, tx);
      return { order: cancelled, organisationId: site.organisationId };
    });
    if (!cancellation) return res.status(409).json({ message: "Cancellation already processed" });
    const { order: updated, organisationId } = cancellation;
    invalidateSubscriptionDashboard(organisationId);
    if (updated.siteId != null) {
      await trackEmployeeActivity(req, {
        siteId: updated.siteId,
        actionType: "order_cancelled",
        orderId: updated.id,
        amount: updated.totalAmount,
        metadata: { approved: true },
      });
    }
    res.json(updated);
  });

  app.post("/api/orders/:id/reject-cancellation", isAuthenticated, async (req, res) => {
    const parsed = cancellationRejectionSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid rejection note" });
    const { note } = parsed.data;
    const userId = (req.session as any)?.userId || "unknown";
    const order = await storage.getOrder(Number(req.params.id));
    if (!order?.siteId || !(await canAccessSite(req, order.siteId)) || !(req as any).managedSiteIds?.includes(order.siteId)) {
      return res.status(403).json({ message: "Insufficient permissions" });
    }
    const updated = await storage.rejectCancellation(Number(req.params.id), userId, note, parsed.data.requestedAt);
    if (!updated) return res.status(409).json({ message: "Cancellation no longer available" });
    res.json(updated);
  });

  app.patch("/api/orders/:id/deliver", isAuthenticated, async (req, res) => {
    if (!(await canAccessOrder(req, Number(req.params.id)))) return res.status(403).json({ message: "Forbidden" });
    let updated;
    try {
      updated = await storage.markDelivered(Number(req.params.id), new Date());
    } catch (error) {
      if (error instanceof GarmentVerificationError) return res.status(error.statusCode).json({ message: error.message });
      throw error;
    }
    if (!updated) return res.status(409).json({ message: "Order cannot be delivered" });
    if (updated.siteId != null) {
      await trackEmployeeActivity(req, {
        siteId: updated.siteId,
        actionType: "order_delivered",
        orderId: updated.id,
        amount: updated.totalAmount,
      });
      const site = await storage.getSite(updated.siteId);
      if (site) {
        await awardOrderPoints(updated.id, site.organisationId)
          .catch((error) => console.error("[Loyalty] Order points award failed", error));
        await awardReferralPoints(updated.id, site.organisationId)
          .catch((error) => console.error("[Loyalty] Referral points award failed", error));
      }
    }
    res.json(updated);
  });

  app.post(api.payments.create.path, isAuthenticated, async (req, res) => {
    const input = z.object({
      orderId: z.coerce.number().int().positive(),
      amount: z.coerce.string().default("0"),
      method: z.string().min(1).max(50),
      reference: z.string().max(255).optional(),
      date: z.coerce.date().optional(),
      creditToApply: z.coerce.string().default("0"),
      surplusDisposition: z.enum(["return", "credit"]).default("return"),
      idempotencyKey: z.string().min(16).max(80).optional(),
    }).parse(req.body);
    const order = await storage.getOrder(input.orderId);
    if (!order || order.siteId == null || !(await canAccessSite(req, order.siteId))) return res.status(403).json({ message: "Forbidden" });
    if (NON_PAYABLE_ORDER_STATUSES.has(order.status)) {
      return res.status(400).json({ message: "Payments cannot be registered for cancelled orders" });
    }
    const employee = await actorEmployee(req, order.siteId);
    const organisationId = Number((req as any).organisationId);
    if (!Number.isInteger(organisationId)) return res.status(403).json({ message: "Organisation context required" });
    const idempotencyKey = input.idempotencyKey ?? `server-${crypto.randomUUID()}`;
    let payment;
    try {
      payment = await recordPaymentWithCredit({
        orderId: input.orderId,
        amountReceived: input.amount,
        method: input.method,
        reference: input.reference,
        paymentDate: input.date,
        creditToApply: input.creditToApply,
        surplusDisposition: input.surplusDisposition,
        idempotencyKey,
        organisationId,
        siteId: order.siteId,
        actorUserId: (req.session as any)?.userId ?? null,
        collectedByEmployeeId: employee?.id ?? null,
      });
    } catch (error) {
      if (respondCashbookDatabaseError(res, error)) return;
      if (error instanceof CreditOperationError) {
        return res.status(error.statusCode).json({ message: error.message });
      }
      throw error;
    }
    if (!payment.idempotentReplay) {
      await trackEmployeeActivity(req, {
        siteId: order.siteId,
        actionType: "payment_collected",
        orderId: input.orderId,
        amount: payment.cashApplied ?? input.amount,
        metadata: {
          method: input.method,
          creditApplied: payment.creditApplied ?? "0",
          creditAdded: payment.creditAdded ?? "0",
        },
      });
    }
    res.status(201).json(payment);
  });

  app.get(api.payments.listByOrder.path, isAuthenticated, async (req, res) => {
    if (!(await canAccessOrder(req, Number(req.params.id)))) return res.status(403).json({ message: "Forbidden" });
    const payments = await storage.getPaymentsByOrder(Number(req.params.id));
    res.json(payments);
  });

  app.get("/api/payments/ledger", isAuthenticated, async (req: any, res) => {
    const parsed = ledgerFilters.safeParse(req.query);
    if (!parsed.success) return res.status(400).json({ message: "Invalid payment ledger filters" });
    const filters = parsed.data;
    const authorised = orgScopedSites(req).filter(Number.isInteger);
    const siteIds = authorised.filter(id => !filters.siteId || id === filters.siteId);
    const zone = await financialZone(req, siteIds);
    const period = ledgerPeriod(filters, zone);
    if (period.from > period.to) return res.status(400).json({ message: "Start date must be before end date" });
    const roles = await Promise.all(siteIds.map(id => effectiveSiteRole(req, id)));
    const managerOrOwner = roles.every(role => role === "owner" || role === "manager");
    const restricted = !managerOrOwner && !req.customTeamSite;
    if (restricted && !req.session?.userId) return res.sendStatus(403);
    const query = ledgerQuery(siteIds, restricted ? req.session.userId : null, period, filters);
    res.set("Cache-Control", "private, no-store");
    if (filters.format === "csv") {
      const client = await pool.connect();
      try {
        res.attachment(`payments-${period.from}-${period.to}.csv`).type("text/csv");
        await pipeline(ledgerCsv(client, query, zone, filters.lang), res);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ERR_STREAM_PREMATURE_CLOSE") {
          console.error("Payment CSV export failed", error);
          if (!res.destroyed) res.destroy();
        }
      } finally {
        client.release();
      }
      return;
    }
    const result = await pool.query(ledgerPage(query, filters.page));
    res.json({ ...period, pageSize, page: filters.page, ...result.rows[0] });
  });

  app.get("/api/customers/:id/credit", isAuthenticated, async (req: any, res) => {
    const customerId = Number(req.params.id);
    const organisationId = Number(req.organisationId);
    if (!Number.isInteger(customerId) || !Number.isInteger(organisationId)) {
      return res.status(400).json({ message: "Invalid customer or organisation" });
    }
    if (!(await canAccessCustomer(req, customerId))) return res.status(403).json({ message: "Forbidden" });

    const result = await pool.query(
      `SELECT c.id, c.name, c.credit_balance, c.total_credit_added, c.total_credit_used
       FROM customers c
       JOIN sites s ON s.id = c.site_id
       WHERE c.id = $1 AND s.organisation_id = $2`,
      [customerId, organisationId],
    );
    if (!result.rowCount) return res.status(404).json({ message: "Customer not found" });
    const history = await pool.query(
      `SELECT ct.*, s.name AS site_name, o.id AS linked_order_id,
              o.order_reference AS "orderReference", o.classic AS "legacyOrderNumber",
              NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), '') AS created_by_name
       FROM credit_transactions ct
       JOIN sites s ON s.id = ct.site_id
       LEFT JOIN (
         SELECT id, site_id, order_reference, row_number() OVER (PARTITION BY site_id ORDER BY created_at, id) AS classic
         FROM orders WHERE site_id IN (SELECT id FROM sites WHERE organisation_id = $2)
       ) o ON o.id = ct.order_id AND o.site_id = ct.site_id
       LEFT JOIN users u ON u.id = ct.created_by
       WHERE ct.customer_id = $1 AND ct.organisation_id = $2 AND ($3::int IS NULL OR ct.site_id = $3)
       ORDER BY ct.created_at DESC, ct.id DESC
       LIMIT 100`,
      [customerId, organisationId, req.customTeamSite ?? null],
    );
    const customer = result.rows[0];
    res.json({
      customerName: customer.name,
      creditBalance: customer.credit_balance,
      totalCreditAdded: customer.total_credit_added,
      totalCreditUsed: customer.total_credit_used,
      history: history.rows,
    });
  });

  app.post("/api/customers/:id/credit", isAuthenticated, async (req: any, res) => {
    const customerId = Number(req.params.id);
    const organisationId = Number(req.organisationId);
    const siteId = requireWriteSite(req, res);
    if (siteId === null) return;
    if (!Number.isInteger(customerId) || !Number.isInteger(organisationId)) {
      return res.status(400).json({ message: "Invalid customer or organisation" });
    }
    if (!(await canAccessCustomer(req, customerId))) return res.status(403).json({ message: "Forbidden" });
    if (!(await requireSiteRole(req, res, siteId, ["owner", "manager"]))) return;
    const body = z.object({
      amount: z.coerce.string(),
      reason: z.enum(CREDIT_REASONS),
      notes: z.string().max(500).optional(),
      idempotencyKey: z.string().min(16).max(80),
    }).parse(req.body);
    try {
      const transaction = await addManualCredit({
        customerId,
        amount: body.amount,
        reason: body.reason,
        notes: body.notes,
        organisationId,
        siteId,
        actorUserId: (req.session as any)?.userId ?? null,
        idempotencyKey: body.idempotencyKey,
      });
      res.status(201).json(transaction);
    } catch (error) {
      if (error instanceof CreditOperationError) {
        return res.status(error.statusCode).json({ message: error.message });
      }
      throw error;
    }
  });

  app.get("/api/analytics/credit-summary", isAuthenticated, async (req: any, res) => {
    const organisationId = Number(req.organisationId);
    if (!Number.isInteger(organisationId)) return res.status(403).json({ message: "Organisation context required" });
    const result = await pool.query(
      `SELECT COUNT(*) FILTER (WHERE c.credit_balance > 0)::int AS clients_with_credit,
              COALESCE(SUM(c.credit_balance), 0)::text AS total_credit_balance,
              COALESCE(SUM(c.total_credit_added), 0)::text AS total_ever_credited,
              COALESCE(SUM(c.total_credit_used), 0)::text AS total_ever_used
       FROM customers c
       JOIN sites s ON s.id = c.site_id
       WHERE s.organisation_id = $1`,
      [organisationId],
    );
    const summary = result.rows[0];
    res.json({
      clientsWithCredit: summary.clients_with_credit,
      totalCreditBalance: summary.total_credit_balance,
      totalEverCredited: summary.total_ever_credited,
      totalEverUsed: summary.total_ever_used,
    });
  });

  app.get(api.expenditures.list.path, isAuthenticated, async (req: any, res) => {
    const expenditures = await storage.getExpendituresBySite(scopedSites(req));
    const linked = await linkedPurchaseExpenses(pool,expenditures.map(e=>e.id));
    res.json(expenditures.map(e=>linked.has(e.id)?{...e,purchasePayment:true}:e));
  });

  app.post(api.expenditures.create.path, isAuthenticated, async (req: any, res) => {
    const siteId = requireWriteSite(req, res);
    if (siteId === null) return;
    if (!(await requireSiteRole(req, res, siteId, ["owner", "manager"]))) return;
    const parsed = api.expenditures.create.input.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Invalid expenditure data", errors: parsed.error.flatten() });
    }
    const input = parsed.data;
    const expenditure = await storage.createExpenditure({
      ...input,
      date: input.date ? new Date(input.date) : new Date(),
      siteId,
    });
    res.status(201).json(expenditure);
  });

  app.patch("/api/expenditures/:id", isAuthenticated, async (req, res) => {
    try {
      if (!(await canAccessExpenditure(req, Number(req.params.id)))) return res.status(403).json({ message: "Forbidden" });
      const expenditure = await storage.getExpenditure(Number(req.params.id));
      if (!expenditure?.siteId || !(await requireSiteRole(req, res, expenditure.siteId, ["owner", "manager"]))) return;
      if ((await linkedPurchaseExpenses(pool,[expenditure.id])).size) return res.status(409).json({code:"PURCHASE_PAYMENT_LOCKED"});
      const body = { ...req.body };
      delete body.siteId;
      if (body.date && typeof body.date === "string") body.date = new Date(body.date);
      const parsed = insertExpenditureSchema.omit({ siteId: true }).partial().strict().safeParse(body);
      if (!parsed.success) return res.status(400).json({ message: "Invalid expenditure data" });
      const updated = await storage.updateExpenditure(Number(req.params.id), parsed.data);
      if (!updated) return res.status(404).json({ message: "Expenditure not found" });
      res.json(updated);
    } catch (err) {
      if (respondCashbookDatabaseError(res, err)) return;
      if (err instanceof z.ZodError) return res.status(400).json({ message: err.issues[0].message });
      throw err;
    }
  });

  app.delete("/api/expenditures/:id", isAuthenticated, async (req, res) => {
    const expenditureId = Number(req.params.id);
    if (!Number.isInteger(expenditureId) || !(await canAccessExpenditure(req, expenditureId))) {
      return res.status(403).json({ message: "Forbidden" });
    }
    const expenditure = await storage.getExpenditure(expenditureId);
    if (!expenditure?.siteId || !(await requireSiteRole(req, res, expenditure.siteId, ["owner", "manager"]))) return;
    if ((await linkedPurchaseExpenses(pool,[expenditure.id])).size) return res.status(409).json({code:"PURCHASE_PAYMENT_LOCKED"});
    const deleted = await storage.deleteExpenditure(expenditureId);
    if (!deleted) return res.status(404).json({ message: "Expenditure not found" });
    res.json({ success: true });
  });

  app.get("/api/reports/calendar", isAuthenticated, async (req: any, res) => {
    const sites = reportSiteScope(req);
    if (sites === null) return res.status(403).json({ message: "Forbidden site" });
    const timeZone = await financialZone(req, sites);
    res.set("Cache-Control", "private, no-store").json({ today: reportingDateString(new Date(), timeZone), timeZone });
  });

  app.get(api.performance.get.path, isAuthenticated, async (req: any, res) => {
    const reportSites = reportSiteScope(req);
    if (reportSites === null) return res.status(403).json({ message: "Forbidden site" });
    const { start, end } = req.query;
    const now = new Date();
    const timeZone = await financialZone(req, reportSites);
    const today = reportingDateString(now, timeZone);
    const { start: startDate, end: endDate } = reportingDateRange(
      (start as string | undefined) ?? `${today.slice(0, 7)}-01`,
      (end as string | undefined) ?? today,
      timeZone,
    );
    if (isNaN(startDate.getTime()) || isNaN(endDate.getTime()) || startDate > endDate) return res.status(400).json({ message: "Invalid date format. Use YYYY-MM-DD." });
    const data = await storage.getPerformanceData(reportSites, startDate, endDate, timeZone);
    res.json(data);
  });

  app.get(api.reports.get.path, isAuthenticated, async (req: any, res) => {
    const reportSites = reportSiteScope(req);
    if (reportSites === null) return res.status(403).json({ message: "Forbidden site" });
    const { start, end } = req.query;
    const now = new Date();
    const timeZone = await financialZone(req, reportSites);
    const today = reportingDateString(now, timeZone);
    const { start: startDate, end: endDate } = reportingDateRange(
      (start as string | undefined) ?? `${today.slice(0, 7)}-01`,
      (end as string | undefined) ?? today,
      timeZone,
    );
    if (isNaN(startDate.getTime()) || isNaN(endDate.getTime()) || startDate > endDate) return res.status(400).json({ message: "Invalid date format. Use YYYY-MM-DD." });
    const data = await storage.getReportData(startDate, endDate, reportSites, timeZone);
    res.json(data);
  });

  app.get("/api/reports/garment-controls", isAuthenticated, garmentControlReportHandler(pool, reportSiteScope));

  app.get("/api/reports/business-evolution", isAuthenticated, async (req: any, res) => {
    const reportSites = reportSiteScope(req);
    if (reportSites === null) return res.status(403).json({ message: "Forbidden site" });
    const params = z.object({
      start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      granularity: z.enum(["day", "week", "month"]).default("month"),
    }).safeParse(req.query);
    if (!params.success) return res.status(400).json({ message: "Invalid report filters" });
    const { start, end, granularity } = params.data;
    const startDay = new Date(`${start}T12:00:00Z`);
    const endDay = new Date(`${end}T12:00:00Z`);
    if (Number.isNaN(startDay.getTime()) || Number.isNaN(endDay.getTime()) ||
        startDay.toISOString().slice(0, 10) !== start || endDay.toISOString().slice(0, 10) !== end ||
        startDay > endDay || endDay.getTime() - startDay.getTime() > 366 * 86400000) {
      return res.status(400).json({ message: "Choose a valid period of at most 366 days" });
    }
    const timeZone = await financialZone(req, reportSites);
    const { start: from, end: to } = reportingDateRange(start, end, timeZone);
    const items = await getBusinessEvolution(from, to, start, end, granularity, reportSites, timeZone);
    res.json({ start, end, granularity, items });
  });

  app.get(api.stats.get.path, isAuthenticated, async (req: any, res) => {
    const stats = await storage.getStatsBySite(scopedSites(req));
    res.json(stats);
  });

  app.get("/api/pilotage/overview", isAuthenticated, async (req: any, res) => {
    try {
      const siteIds = pilotageSites(req);
      if (!siteIds.length) return res.status(403).json({ message: "Forbidden" });
      res.json(await getPilotageOverview(pool, siteIds, new Date(), await financialZone(req, siteIds)));
    } catch (error) {
      console.error("Pilotage overview failed", error);
      res.status(500).json({ message: "Overview unavailable" });
    }
  });

  app.get("/api/pilotage/today", isAuthenticated, async (req: any, res) => {
    const siteIds = pilotageSites(req);
    if (!siteIds.length) return res.status(403).json({ message: "Forbidden" });
    const timeZone = await financialZone(req, siteIds);
    const date = reportingDateString(new Date(), timeZone);
    const { start, end } = reportingDateRange(date, date, timeZone);
    const args = [siteIds, start, end];
    try {
      const [orderCount, orderList, customerCount, customerList, collections, expenses] = await Promise.all([
        pool.query('SELECT COUNT(*)::int AS count FROM orders WHERE site_id = ANY($1::int[]) AND entry_date BETWEEN $2 AND $3 AND status <> \'cancelled\'', args),
        pool.query('SELECT o.id, COALESCE(o.order_reference, o.order_number::text) AS "orderNumber", o.order_number AS "legacyOrderNumber", o.status, o.total_amount, c.name AS customer_name FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY site_id ORDER BY created_at, id)::int AS order_number FROM orders WHERE site_id=ANY($1::int[])) o JOIN customers c ON c.id = o.customer_id WHERE o.site_id = ANY($1::int[]) AND o.entry_date BETWEEN $2 AND $3 AND o.status <> \'cancelled\' ORDER BY o.entry_date DESC, o.id DESC LIMIT 5', args),
        pool.query('SELECT COUNT(*)::int AS count FROM customers WHERE site_id = ANY($1::int[]) AND created_at BETWEEN $2 AND $3', args),
        pool.query('SELECT id, name FROM customers WHERE site_id = ANY($1::int[]) AND created_at BETWEEN $2 AND $3 ORDER BY created_at DESC, id DESC LIMIT 5', args),
        pool.query('SELECT COALESCE(SUM(p.amount), 0)::text AS amount FROM payments p JOIN orders o ON o.id = p.order_id WHERE o.site_id = ANY($1::int[]) AND p.method IS DISTINCT FROM \'Client Credit\' AND p.date BETWEEN $2 AND $3 AND o.status <> \'cancelled\'', args),
        pool.query('SELECT COALESCE(SUM(amount), 0)::text AS amount FROM expenditures WHERE site_id = ANY($1::int[]) AND date BETWEEN $2 AND $3', args),
      ]);
      res.json({ date, ordersCount: orderCount.rows[0].count, recentOrders: orderList.rows, newCustomersCount: customerCount.rows[0].count, newCustomers: customerList.rows, collections: Number(collections.rows[0].amount), expenses: Number(expenses.rows[0].amount) });
    } catch (error) {
      console.error('Pilotage daily summary failed', error);
      res.status(500).json({ message: 'Failed to load daily summary' });
    }
  });

  app.get("/api/machines", isAuthenticated, async (req: any, res) => {
    const machines = await storage.getMachines(scopedSites(req), (req.session as any).userId);
    const {rows} = await pool.query(
      "SELECT machine_id FROM production_cycles WHERE machine_id=ANY($1::int[]) AND status IN ('preparing','running')",
      [machines.map(m=>m.id)]
    );
    const reserved = new Set(rows.map(row=>row.machine_id));
    res.json(machines.map(m=>({...m,cycleReserved:reserved.has(m.id)})));
  });

  const MACHINE_NUMERIC = ["capacityKg", "utilizationRate", "cycleCount", "totalKgProcessed", "maintenanceIntervalHours", "maintenanceCost"];
  const MACHINE_INTEGER = ["maintenanceIntervalDays"];
  const MACHINE_DATES = ["purchaseDate", "lastMaintenanceDate"];
  const machinePatchSchema = insertMachineSchema
    .omit({ userId: true, siteId: true })
    .partial()
    .strict();
  const machineUsageSchema = z.object({
    orderId: z.coerce.number().int().positive().nullish(),
    usageDate: z.coerce.date().optional(),
    weightProcessed: z.coerce.number().min(0).max(1_000_000).default(0),
    cycleDurationMinutes: z.coerce.number().int().min(0).max(100_000).default(0),
  }).strict();

  app.post("/api/machines", isAuthenticated, async (req: any, res) => {
    try {
      const siteId = requireWriteSite(req, res);
      if (siteId === null) return;
      if (!(await requireSiteRole(req, res, siteId, ["owner", "manager"]))) return;
      let body = sanitizeNumeric(req.body, MACHINE_NUMERIC);
      body = sanitizeInteger(body, MACHINE_INTEGER);
      body = sanitizeDates(body, MACHINE_DATES);
      if (!body.capacityKg) body.capacityKg = "0";
      const input = insertMachineSchema.parse({ ...body, userId: (req.session as any).userId, siteId });
      const machine = await storage.createMachine(input);
      res.status(201).json(machine);
    } catch (err) {
      if (err instanceof z.ZodError) return res.status(400).json({ message: err.issues[0].message, field: err.issues[0].path.join(".") });
      console.error("Machine save failed:", err);
      res.status(400).json({ message: "Invalid machine data" });
    }
  });

  app.patch("/api/machines/:id", isAuthenticated, async (req, res) => {
    const machine = await storage.getMachine(Number(req.params.id));
    if (!machine?.siteId) return res.status(404).json({ message: "Machine not found" });
    if (!(await requireSiteRole(req, res, machine.siteId, ["owner", "manager"]))) return;
    let body = sanitizeNumeric(req.body, MACHINE_NUMERIC);
    body = sanitizeInteger(body, MACHINE_INTEGER);
    body = sanitizeDates(body, MACHINE_DATES);
    const parsed = machinePatchSchema.safeParse(body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid machine data" });
    let updated;
    try {
      updated = await storage.updateMachine(Number(req.params.id), machine.siteId, parsed.data);
    } catch (error) {
      if (error instanceof GarmentVerificationError) return res.status(error.statusCode).json({message:error.message});
      throw error;
    }
    if (!updated) return res.status(404).json({ message: "Machine not found" });
    res.json(updated);
  });

  app.delete("/api/machines/:id", isAuthenticated, async (req, res) => {
    if (!(await requireResourceRole(req, res, async () => (await storage.getMachine(Number(req.params.id)))?.siteId, ["owner", "manager"]))) return;
    const deleted = await storage.deleteMachine(Number(req.params.id));
    if (!deleted) return res.status(404).json({ message: "Machine not found" });
    res.json({ success: true });
  });

  app.post("/api/machines/:id/usage", isAuthenticated, async (req: any, res) => {
    const machineId = Number(req.params.id);
    if (!(await canAccessMachine(req, machineId))) return res.status(403).json({ message: "Forbidden" });
    const machine = await storage.getMachine(machineId);
    if (!machine?.siteId) return res.status(404).json({ message: "Machine not found" });
    if (!managementSites(req).includes(machine.siteId)) return res.sendStatus(403);
    if (machine.status!=="active") return res.sendStatus(409);
    const parsed = machineUsageSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid machine usage data" });
    const body = parsed.data;
    const orderId = body.orderId ?? null;
    if (orderId !== null) {
      const order = await storage.getOrder(orderId);
      if (!order || order.siteId !== machine.siteId || !(await canAccessOrder(req, orderId))) {
        return res.status(400).json({ message: "Order must belong to the machine's site" });
      }
    }
    try {
      const usage = await storage.createMachineUsage({
        machineId,
        orderId,
        siteId: machine.siteId,
        usageDate: body.usageDate ?? new Date(),
        weightProcessed: String(body.weightProcessed),
        cycleDurationMinutes: body.cycleDurationMinutes,
      } as any);
      res.status(201).json(usage);
    } catch(error) {
      if(error instanceof MachineUnavailable) return res.status(409).json({message:error.message});
      throw error;
    }
  });

  app.get("/api/production-cycles/candidates", isAuthenticated, async (req: any, res) => {
    const sites = managementSites(req);
    if (!sites.length || req.customTeamSite) return res.sendStatus(403);
    res.set("Cache-Control","private, no-store").json(await cycleCandidates(pool, sites));
  });

  app.get("/api/production-cycles", isAuthenticated, async (req: any, res) => {
    const siteIds = scopedSites(req);
    if (!siteIds.length) return res.json([]);
    // The stock picker does not need customer or order details.
    if (req.query.view === "inventory") {
      const { rows } = await pool.query(
        `SELECT pc.id, pc.site_id AS "siteId", pc.stage, m.name AS "machineName"
           FROM production_cycles pc JOIN machines m ON m.id=pc.machine_id AND m.site_id=pc.site_id
          WHERE pc.site_id = ANY($1::int[]) AND pc.status IN ('preparing','running')
          ORDER BY pc.created_at DESC, pc.id DESC`, [siteIds]);
      return res.json(rows);
    }
    const result = await pool.query(
      `SELECT pc.id, pc.machine_id AS "machineId", pc.site_id AS "siteId",
         pc.stage, pc.status, pc.capacity_kg AS "capacityKg",
         pc.total_weight_kg AS "totalWeightKg",
         pc.planned_duration_minutes AS "plannedDurationMinutes",
         pc.actual_duration_minutes AS "actualDurationMinutes",
         pc.started_at AS "startedAt", pc.completed_at AS "completedAt",
         m.name AS "machineName",
         COALESCE(json_agg(json_build_object(
           'id', pco.id, 'orderId', o.id, 'customerName', c.name,
           'legacyOrderNumber', o.classic, 'orderReference', o.order_reference,
           'weightKg', pco.weight_kg, 'status', o.status
         ) ORDER BY pco.added_at) FILTER (WHERE pco.id IS NOT NULL), '[]') AS orders
       FROM production_cycles pc
       JOIN machines m ON m.id = pc.machine_id
       LEFT JOIN production_cycle_orders pco ON pco.cycle_id = pc.id
       LEFT JOIN (
         SELECT id, customer_id, site_id, status, order_reference,
                row_number() OVER (PARTITION BY site_id ORDER BY created_at, id) AS classic
         FROM orders WHERE site_id = ANY($1::int[])
       ) o ON o.id = pco.order_id AND o.site_id = pc.site_id
       LEFT JOIN customers c ON c.id = o.customer_id
       WHERE pc.site_id = ANY($1::int[]) AND pc.status IN ('preparing', 'running')
       GROUP BY pc.id, m.name
       ORDER BY CASE pc.status WHEN 'running' THEN 0 ELSE 1 END, pc.created_at`,
      [siteIds],
    );
    res.json(result.rows);
  });

  app.post("/api/production-cycles", isAuthenticated, async (req: any, res) => {
    const machineId = Number(req.body.machineId);
    const stage = req.body.stage;
    if (stage !== "washing" && stage !== "drying") return res.sendStatus(400);
    const plannedDurationMinutes = Math.max(0, Number(req.body.plannedDurationMinutes || 0));
    if (!(await canAccessMachine(req, machineId))) return res.status(403).json({ message: "Forbidden" });
    const machine = await storage.getMachine(machineId);
    if (!machine?.siteId || !managementSites(req).includes(machine.siteId)) return res.sendStatus(403);
    if (!Number.isInteger(plannedDurationMinutes) || plannedDurationMinutes > 100000) return res.sendStatus(400);
    if (machine.status !== "active" || !(Number(machine.capacityKg) > 0)) {
      return res.status(400).json({ message: "Machine must be active with capacity greater than zero" });
    }
    if ((stage === "washing" && machine.type !== "washer") || (stage === "drying" && machine.type !== "dryer")) {
      return res.status(400).json({ message: "Machine type does not match the production stage" });
    }
    try {
      const result = await pool.query(
        `INSERT INTO production_cycles
          (machine_id, site_id, stage, status, capacity_kg, planned_duration_minutes)
         SELECT id, site_id, $3, 'preparing', capacity_kg, $5 FROM machines
         WHERE id=$1 AND site_id=$2 AND status='active' AND capacity_kg=$4 AND type=$6
         FOR UPDATE RETURNING id`,
        [machineId, machine.siteId, stage, machine.capacityKg, plannedDurationMinutes, machine.type],
      );
      if (!result.rowCount) return res.sendStatus(409);
      res.status(201).json({ id: result.rows[0].id });
    } catch (error: any) {
      if (error?.code === "23505") return res.status(409).json({ message: "This machine already has an active cycle" });
      throw error;
    }
  });

  app.post("/api/production-cycles/:id/orders", isAuthenticated, async (req: any, res) => {
    const cycleId = Number(req.params.id);
    const orderId = Number(req.body.orderId);
    const weightKg = Number(req.body.weightKg);
    if (!Number.isInteger(orderId) || !Number.isFinite(weightKg) || weightKg <= 0 || Math.abs(weightKg*100-Math.round(weightKg*100)) > 1e-7) {
      return res.status(400).json({ message: "A valid order and positive weight are required" });
    }
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      // Serialize cycle assignment for one order so two operators cannot place it
      // into different active machine loads at the same time.
      await client.query("SELECT pg_advisory_xact_lock($1)", [orderId]);
      const cycleResult = await client.query(
        `SELECT pc.*, m.capacity_kg AS live_capacity, m.type machine_type, m.status machine_status, m.site_id machine_site
         FROM production_cycles pc JOIN machines m ON m.id = pc.machine_id
         WHERE pc.id = $1 FOR UPDATE`,
        [cycleId],
      );
      const cycle = cycleResult.rows[0];
      if (!cycle || !managementSites(req).includes(Number(cycle.site_id))) {
        await client.query("ROLLBACK");
        return res.status(404).json({ message: "Cycle not found" });
      }
      if (cycle.status !== "preparing") {
        await client.query("ROLLBACK");
        return res.status(409).json({ message: "Orders can only be added while a cycle is being prepared" });
      }
      if (!await validLoad(client, cycle, orderId)) {
        await client.query("ROLLBACK");
        return res.status(400).json({ message: "Order is not eligible for this cycle" });
      }
      const activeElsewhere = await client.query(
        `SELECT 1 FROM production_cycle_orders pco
         JOIN production_cycles pc ON pc.id = pco.cycle_id
         WHERE pco.order_id = $1 AND pc.status IN ('preparing', 'running') AND pc.id <> $2
         LIMIT 1`,
        [orderId, cycleId],
      );
      if (activeElsewhere.rowCount) {
        await client.query("ROLLBACK");
        return res.status(409).json({ message: "Order already belongs to another active cycle" });
      }
      const existingWeight = await client.query(
        `SELECT COALESCE(weight_kg, 0)::text AS weight
         FROM production_cycle_orders WHERE cycle_id = $1 AND order_id = $2`,
        [cycleId, orderId],
      );
      const nextWeight = Number(cycle.total_weight_kg) - Number(existingWeight.rows[0]?.weight || 0) + weightKg;
      if (Math.round(nextWeight*100) > Math.round(Number(cycle.capacity_kg)*100)) {
        await client.query("ROLLBACK");
        return res.status(400).json({ message: "Machine capacity would be exceeded" });
      }
      await client.query(
        `INSERT INTO production_cycle_orders (cycle_id, order_id, weight_kg)
         VALUES ($1, $2, $3)
         ON CONFLICT (cycle_id, order_id) DO UPDATE SET weight_kg = EXCLUDED.weight_kg`,
        [cycleId, orderId, weightKg],
      );
      await client.query(
        `UPDATE production_cycles
         SET total_weight_kg = (SELECT COALESCE(SUM(weight_kg), 0) FROM production_cycle_orders WHERE cycle_id = $1)
         WHERE id = $1`,
        [cycleId],
      );
      await client.query("COMMIT");
      res.json({ success: true });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });

  app.delete("/api/production-cycles/:id/orders/:orderId", isAuthenticated, async (req: any, res) => {
    const cycleId = Number(req.params.id);
    const orderId = Number(req.params.orderId);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const cycle = await client.query(
        `SELECT id FROM production_cycles
         WHERE id = $1 AND site_id = ANY($2::int[]) AND status = 'preparing'
         FOR UPDATE`,
        [cycleId, managementSites(req)],
      );
      if (!cycle.rowCount) {
        await client.query("ROLLBACK");
        return res.status(404).json({ message: "Cycle not found or already started" });
      }
      const removed = await client.query(
        `DELETE FROM production_cycle_orders WHERE cycle_id = $1 AND order_id = $2 RETURNING id`,
        [cycleId, orderId],
      );
      if (!removed.rowCount) {
        await client.query("ROLLBACK");
        return res.status(404).json({ message: "Cycle order not found" });
      }
      const updated = await client.query(
        `UPDATE production_cycles
         SET total_weight_kg = COALESCE((SELECT SUM(weight_kg) FROM production_cycle_orders WHERE cycle_id = $1), 0)
         WHERE id = $1
         RETURNING total_weight_kg AS "totalWeightKg"`,
        [cycleId],
      );
      await client.query("COMMIT");
      res.json({ success: true, totalWeightKg: updated.rows[0].totalWeightKg });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });

  app.delete("/api/production-cycles/:id", isAuthenticated, async (req: any, res) => {
    const cycleId = Number(req.params.id);
    const result = await pool.query(
      `DELETE FROM production_cycles
       WHERE id = $1 AND site_id = ANY($2::int[]) AND status = 'preparing'
       RETURNING id`,
      [cycleId, managementSites(req)],
    );
    if (!result.rowCount) return res.status(409).json({ message: "Only a cycle in preparation can be cancelled" });
    res.json({ success: true });
  });

  app.post("/api/production-cycles/:id/start", isAuthenticated, async (req: any, res) => {
    const cycleId = Number(req.params.id);
    const userId = (req.session as any)?.userId || null;
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const cycleResult = await client.query(
        `SELECT pc.*, m.capacity_kg AS live_capacity, m.type machine_type, m.status machine_status, m.site_id machine_site
         FROM production_cycles pc JOIN machines m ON m.id = pc.machine_id
         WHERE pc.id = $1 FOR UPDATE`,
        [cycleId],
      );
      const cycle = cycleResult.rows[0];
      if (!cycle || !managementSites(req).includes(Number(cycle.site_id))) {
        await client.query("ROLLBACK");
        return res.status(404).json({ message: "Cycle not found" });
      }
      if (cycle.status !== "preparing" || Number(cycle.total_weight_kg) <= 0 || !await validLoad(client, cycle)) {
        await client.query("ROLLBACK");
        return res.status(409).json({ message: "A prepared cycle needs at least one order before starting" });
      }
      await client.query(
        `UPDATE production_cycles SET status = 'running', started_at = NOW(), started_by = $2, capacity_kg = $3 WHERE id = $1`,
        [cycleId, userId, cycle.capacity_kg],
      );
      await client.query(
        `UPDATE orders SET status = $2, updated_at = NOW()
         WHERE site_id = $3 AND status NOT IN ('cancelled', 'canceled', 'cancellation_requested', 'delivered')
           AND id IN (SELECT order_id FROM production_cycle_orders WHERE cycle_id = $1)`,
        [cycleId, cycle.stage, cycle.site_id],
      );
      await client.query(
        `INSERT INTO order_status_history (order_id, status, changed_by, notes)
         SELECT pco.order_id, $2, $3, 'Production cycle #' || $1::int::text
         FROM production_cycle_orders pco
         INNER JOIN orders o ON o.id = pco.order_id AND o.site_id = $4
         WHERE pco.cycle_id = $1 AND o.status = $2`,
        [cycleId, cycle.stage, userId, cycle.site_id],
      );
      await client.query("COMMIT");
      res.json({ success: true });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });

  app.post("/api/production-cycles/:id/complete", isAuthenticated, async (req: any, res) => {
    const cycleId = Number(req.params.id);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const cycleResult = await client.query(
        `SELECT * FROM production_cycles WHERE id = $1 FOR UPDATE`,
        [cycleId],
      );
      const cycle = cycleResult.rows[0];
      if (!cycle || !managementSites(req).includes(Number(cycle.site_id))) {
        await client.query("ROLLBACK");
        return res.status(404).json({ message: "Cycle not found" });
      }
      if (cycle.status !== "running") {
        await client.query("ROLLBACK");
        return res.status(409).json({ message: "Only a running cycle can be completed" });
      }
      if (!cycle.started_at) {
        await client.query("ROLLBACK");
        return res.status(409).json({ message: "Cycle has no recorded start time" });
      }
      const nextStatus = cycle.stage === "washing" ? "drying" : "ironing";
      const actualDuration = Math.max(1, Math.round((Date.now() - new Date(cycle.started_at).getTime()) / 60000));
      await client.query(
        `UPDATE production_cycles
         SET status = 'completed', completed_at = NOW(), actual_duration_minutes = $2
         WHERE id = $1`,
        [cycleId, actualDuration],
      );
      await client.query(
        `INSERT INTO machine_usage
          (machine_id, site_id, usage_date, weight_processed, cycle_duration_minutes)
         VALUES ($1, $2, NOW(), $3, $4)`,
        [cycle.machine_id, cycle.site_id, cycle.total_weight_kg, actualDuration],
      );
      await client.query(
        `UPDATE machines
         SET cycle_count = cycle_count + 1,
             total_kg_processed = total_kg_processed + $2
         WHERE id = $1 AND site_id = $3`,
        [cycle.machine_id, cycle.total_weight_kg, cycle.site_id],
      );
      await client.query(
        `UPDATE orders SET status = $2, updated_at = NOW()
         WHERE site_id = $3 AND status NOT IN ('cancelled', 'canceled', 'cancellation_requested', 'delivered')
           AND id IN (SELECT order_id FROM production_cycle_orders WHERE cycle_id = $1)`,
        [cycleId, nextStatus, cycle.site_id],
      );
      await client.query(
        `INSERT INTO order_status_history (order_id, status, changed_by, notes)
         SELECT pco.order_id, $2, pc.started_by, 'Completed production cycle #' || $1::int::text
         FROM production_cycle_orders pco
         INNER JOIN production_cycles pc ON pc.id = pco.cycle_id
         INNER JOIN orders o ON o.id = pco.order_id AND o.site_id = $3
         WHERE pco.cycle_id = $1 AND o.status = $2`,
        [cycleId, nextStatus, cycle.site_id],
      );
      await client.query("COMMIT");
      res.json({ success: true, nextStatus, actualDurationMinutes: actualDuration });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });

  app.get("/api/employees/performance", isAuthenticated, async (req: any, res) => {
    const period = z.enum(["day", "week", "month", "year"]).catch("month").parse(req.query.period);
    const now = new Date();
    const range = decisionRange(period, now, await financialZone(req));
    const result = await pool.query(employeePerformanceSql, [scopedSites(req), range.start, now, range.startDay, range.endDay]);
    res.json({ period, range, rows: result.rows });
  });

  app.get("/api/employees", isAuthenticated, async (req: any, res) => {
    const employees = await storage.getEmployees(scopedSites(req), (req.session as any).userId);
    res.json(employees);
  });

  const EMPLOYEE_NUMERIC = ["salary", "kgProcessed", "ordersHandled"];
  const EMPLOYEE_INTEGER = ["ordersHandled"];
  const EMPLOYEE_DATES = ["dateHired"];
  const employeePatchSchema = insertEmployeeSchema
    .omit({ userId: true, authUserId: true, siteId: true, kgProcessed: true, ordersHandled: true })
    .partial()
    .strict();
  const attendanceSchema = z.object({
    workDate: z.coerce.date().optional(),
    checkInAt: z.coerce.date().nullish(),
    checkOutAt: z.coerce.date().nullish(),
    status: z.enum(["present", "late", "absent"]).default("present"),
  }).strict();
  const attendanceCorrectionSchema = attendanceSchema.extend({
    correctionReason: z.string().trim().min(8).max(500),
  });
  const attendanceDay = (value = new Date()) => new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
  const validateAttendanceWindow = (checkInAt?: Date | null, checkOutAt?: Date | null) => {
    if (!checkInAt || !checkOutAt) return null;
    const durationHours = (checkOutAt.getTime() - checkInAt.getTime()) / 3_600_000;
    if (durationHours < 0) return "Check-out cannot be before check-in";
    if (durationHours > 16) return "Attendance duration cannot exceed 16 hours";
    return null;
  };

  app.post("/api/employees", isAuthenticated, async (req: any, res) => {
    try {
      const siteId = requireWriteSite(req, res);
      if (siteId === null) return;
      if (!(await requireSiteRole(req, res, siteId, ["owner", "manager"]))) return;
      let body = sanitizeNumeric(req.body, EMPLOYEE_NUMERIC);
      body = sanitizeInteger(body, EMPLOYEE_INTEGER);
      body = sanitizeDates(body, EMPLOYEE_DATES);
      if (req.customTeamSite) delete body.authUserId;
      const input = insertEmployeeSchema.parse({ ...body, userId: (req.session as any).userId, siteId });
      const employee = await storage.createEmployee(input);
      res.status(201).json(employee);
    } catch (err) {
      if (err instanceof z.ZodError) return res.status(400).json({ message: err.issues[0].message, field: err.issues[0].path.join(".") });
      console.error("Employee save failed:", err);
      res.status(400).json({ message: "Invalid employee data" });
    }
  });

  app.patch("/api/employees/:id", isAuthenticated, async (req, res) => {
    const employee = await storage.getEmployee(Number(req.params.id));
    if (!employee?.siteId) return res.status(404).json({ message: "Employee not found" });
    if (!(await requireSiteRole(req, res, employee.siteId, ["owner", "manager"]))) return;
    let body = sanitizeNumeric(req.body, EMPLOYEE_NUMERIC);
    body = sanitizeInteger(body, EMPLOYEE_INTEGER);
    body = sanitizeDates(body, EMPLOYEE_DATES);
    // These metrics are displayed in the edit form but are read-only. Ignore
    // them when older clients include them instead of rejecting the whole edit.
    const { kgProcessed: _kgProcessed, ordersHandled: _ordersHandled, ...editableBody } = body;
    const parsed = employeePatchSchema.safeParse(editableBody);
    if (!parsed.success) return res.status(400).json({ message: "Invalid employee data" });
    const updated = await storage.updateEmployee(Number(req.params.id), employee.siteId, parsed.data);
    if (!updated) return res.status(404).json({ message: "Employee not found" });
    res.json(updated);
  });

  app.delete("/api/employees/:id", isAuthenticated, async (req, res) => {
    if (!(await requireResourceRole(req, res, async () => (await storage.getEmployee(Number(req.params.id)))?.siteId, ["owner", "manager"]))) return;
    const deleted = await storage.deleteEmployee(Number(req.params.id));
    if (!deleted) return res.status(404).json({ message: "Employee not found" });
    res.json({ success: true });
  });

  app.post("/api/employees/:id/attendance", isAuthenticated, async (req, res) => {
    const employeeId = Number(req.params.id);
    const employee = await storage.getEmployee(employeeId);
    if (!employee?.siteId) return res.status(404).json({ message: "Employee not found" });
    if (!(await requireSiteRole(req, res, employee.siteId, ["owner", "manager"]))) return;
    const parsed = attendanceSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid attendance data" });
    const body = parsed.data;
    const workDate = attendanceDay(body.workDate ?? new Date());
    const existing = await storage.getEmployeeAttendanceForDay(employeeId, workDate);
    if (existing) return res.status(409).json({ message: "Attendance already exists for this employee and date" });
    const windowError = validateAttendanceWindow(body.checkInAt, body.checkOutAt);
    if (windowError) return res.status(400).json({ message: windowError });
    const attendance = await storage.createEmployeeAttendance({
      employeeId,
      siteId: employee.siteId,
      workDate,
      checkInAt: body.checkInAt ?? null,
      checkOutAt: body.checkOutAt ?? null,
      status: body.status,
    } as any);
    res.status(201).json(attendance);
  });

  app.get("/api/attendance/today", isAuthenticated, async (req: any, res) => {
    const siteId = requireWriteSite(req, res);
    if (siteId === null) return;
    const rows = await storage.getSiteAttendanceForDay(siteId, attendanceDay());
    res.json(rows);
  });

  app.post("/api/employees/:id/attendance/check-in", isAuthenticated, async (req, res) => {
    const employeeId = Number(req.params.id);
    const employee = await storage.getEmployee(employeeId);
    if (!employee?.siteId) return res.status(404).json({ message: "Employee not found" });
    if (!(await requireSiteRole(req, res, employee.siteId, ["owner", "manager"]))) return;
    const workDate = attendanceDay();
    const existing = await storage.getEmployeeAttendanceForDay(employeeId, workDate);
    if (existing?.checkInAt) return res.status(409).json({ message: "Employee is already checked in" });
    if (existing) {
      const updated = await storage.updateEmployeeAttendance(existing.id, employee.siteId, { checkInAt: new Date(), status: "present", updatedAt: new Date() });
      return res.json(updated);
    }
    const created = await storage.createEmployeeAttendance({ employeeId, siteId: employee.siteId, workDate, checkInAt: new Date(), status: "present" } as any);
    res.status(201).json(created);
  });

  app.post("/api/employees/:id/attendance/check-out", isAuthenticated, async (req, res) => {
    const employeeId = Number(req.params.id);
    const employee = await storage.getEmployee(employeeId);
    if (!employee?.siteId) return res.status(404).json({ message: "Employee not found" });
    if (!(await requireSiteRole(req, res, employee.siteId, ["owner", "manager"]))) return;
    const existing = await storage.getEmployeeAttendanceForDay(employeeId, attendanceDay());
    if (!existing?.checkInAt) return res.status(409).json({ message: "Employee has not checked in" });
    if (existing.checkOutAt) return res.status(409).json({ message: "Employee is already checked out" });
    const now = new Date();
    const windowError = validateAttendanceWindow(new Date(existing.checkInAt), now);
    if (windowError) return res.status(400).json({ message: windowError });
    const updated = await storage.updateEmployeeAttendance(existing.id, employee.siteId, { checkOutAt: now, updatedAt: now });
    res.json(updated);
  });

  app.patch("/api/employees/:id/attendance/:attendanceId", isAuthenticated, async (req: any, res) => {
    const employeeId = Number(req.params.id);
    const employee = await storage.getEmployee(employeeId);
    if (!employee?.siteId) return res.status(404).json({ message: "Employee not found" });
    if (!(await requireSiteRole(req, res, employee.siteId, ["owner", "manager"]))) return;
    const parsed = attendanceCorrectionSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "A correction reason of at least 8 characters is required" });
    const { correctionReason, ...body } = parsed.data;
    const windowError = validateAttendanceWindow(body.checkInAt, body.checkOutAt);
    if (windowError) return res.status(400).json({ message: windowError });
    const updated = await storage.updateEmployeeAttendance(Number(req.params.attendanceId), employee.siteId, {
      ...body,
      workDate: body.workDate ? attendanceDay(body.workDate) : undefined,
      correctedBy: (req.session as any).userId,
      correctionReason,
      updatedAt: new Date(),
    });
    if (!updated || updated.employeeId !== employeeId) return res.status(404).json({ message: "Attendance not found" });
    res.json(updated);
  });

  app.get("/api/plans", async (req, res) => {
    const plans = await storage.getPlans();
    res.json((await saasRequestEnabled(req)) ? Object.values(SAAS_PLANS).map(p => ({ ...p, id: p.slug, price: String(p.priceXaf), maxOrders: null, maxUsers: p.staff + 1, active: true, features: [] })) : plans);
  });

  app.get("/api/subscriptions/current", isAuthenticated, async (req, res) => {
    if (!(await requireOwnerOrganisation(req, res))) return;
    if (await saasRequestEnabled(req)) return res.status(410).json({ code: "USE_SAAS_CURRENT" });
    const sub = await storage.getUserSubscription((req.session as any).userId);
    res.json(sub);
  });

  app.post("/api/subscriptions/activate", isAuthenticated, rateLimit({ name: "subscription-activate", windowMs: 60 * 60 * 1000, max: 10, key: (req) => String(req.session?.userId || ""), keyOnly: true }), async (req, res) => {
    if (saasOrganisationDeferred((req as any).organisationId) || await saasUserDeferred((req.session as any)?.userId)) return res.status(403).json({code:"SAAS_ORGANISATION_DEFERRED"});
    if (!(await requireOwnerOrganisation(req, res))) return;
    if (await saasRequestEnabled(req)) return res.status(410).json({ code: "PAYMENT_CONFIRMATION_REQUIRED", message: "Use the SaaS invoice checkout; free activation is disabled." });
    const planId = Number(req.body?.planId);
    if (!Number.isSafeInteger(planId) || planId < 1) return res.status(400).json({ message: "Valid planId required" });
    try {
      const sub = await storage.createSubscription((req.session as any).userId, planId);
      res.status(201).json(sub);
    } catch (err) {
      res.status(400).json({ message: "Failed to activate plan" });
    }
  });
  app.post("/api/subscriptions/pay", isAuthenticated, (_req, res) => {
    res.status(410).json({ message: "This simulated payment flow is closed. Refresh the app to activate a plan without payment." });
  });

  app.get("/api/reception", isAuthenticated, async (req: any, res) => {
    const sites = scopedSites(req);
    if (sites.length !== 1 || sites[0] !== req.siteId || !req.session.userId) return res.sendStatus(403);
    if (req.query.search !== undefined) {
      const text = z.string().trim().min(1).max(80).safeParse(req.query.search);
      if (!text.success) return res.status(400).json({ message: "Invalid search" });
      const results = await searchReception(pool, sites[0], text.data,
        !req.customTeamSite || permits(req.teamProfile, "customers"));
      return res.set("Cache-Control", "private, no-store").json(results);
    }
    const data = await getReception(pool, sites[0], req.session.userId, await financialZone(req, sites),
      !req.customTeamSite || permits(req.teamProfile, "payments"));
    res.set("Cache-Control", "private, no-store").json(data);
  });

  app.get("/api/analytics/dashboard", isAuthenticated, async (req, res) => {
    const userId = (req.session as any).userId as string;
    const sessionSiteId = (req.session as any).currentSiteId;
    // If session has no currentSiteId, look it up from the user record
    let siteId: number | null | undefined = sessionSiteId;
    if (sessionSiteId === undefined) {
      const { db } = await import("./db");
      const { users } = await import("@shared/models/auth");
      const { eq } = await import("drizzle-orm");
      const userRow = await db.select({ currentSiteId: users.currentSiteId }).from(users).where(eq(users.id, userId)).limit(1);
      siteId = userRow[0]?.currentSiteId ?? null;
    }
    const allSites = siteId === null || siteId === undefined;
    const timeZone = await financialZone(req, allSites ? scopedSites(req) : [siteId as number]);
    const data = await storage.getDashboardData(allSites ? scopedSites(req) : (siteId as number), allSites, timeZone,
      (req as any).isOrganisationOwner === true && (allSites || scopedSites(req).includes(siteId as number)));
    res.set("Cache-Control", "private, no-store").json({ ...data, timeZone });
  });

  app.get("/api/analytics/kpis", isAuthenticated, async (req: any, res) => {
    const period = (req.query.period as string) || "month";
    const data = await storage.getAnalyticsKpis(period, scopedSites(req));
    res.json(data);
  });

  app.get("/api/analytics/decision-cockpit", isAuthenticated, async (req: any, res) => {
    const period = z.enum(["day", "week", "month", "year"]).catch("month").parse(req.query.period);
    const siteIds = scopedSites(req);
    if (!siteIds.length) return res.json({ period, metrics: {}, stages: [], confidence: { level: "insufficient", score: 0 } });

    const now = new Date();
    const timeZone = await financialZone(req);
    const { start, startDay, endDay } = decisionRange(period, now, timeZone);
    const costBasis = req.query.costBasis === "separate" ? "separate" : "included";
    const categories = (value: unknown, fallback: string[]) => typeof value === "string"
      ? value.slice(0,1000).split(",").map(x=>x.trim().toLowerCase()).filter(Boolean).slice(0,30) : fallback;
    const fixedCategories = categories(req.query.fixedCategories, ["loyer","rent","salaire","salary","salaires"]);
    const variableCategories = categories(req.query.variableCategories, ["eau","water","electricite","électricité","electricity","transport","carburant","fuel","produits","products","fournitures","supplies"]).filter(x=>!fixedCategories.includes(x));
    const { start: previousStart } = previousReportingPeriod(startDay, endDay, timeZone);

    const organisationSiteIds = orgScopedSites(req);
    const [ordersResult, previousResult, machineResult, teamResult, qualityResult, forecastResult, benchmarkResult, inventoryCostResult] = await Promise.all([
      pool.query(
        `WITH scoped_orders AS (
           SELECT o.*,
             COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.order_id = o.id), 0) AS paid
           FROM orders o
           WHERE o.site_id = ANY($1::int[]) AND o.entry_date >= $2 AND o.entry_date <= $3
         ), scoped_expenses AS (
           SELECT amount, LOWER(TRIM(COALESCE(category, ''))) AS category
           FROM expenditures
           WHERE site_id = ANY($1::int[]) AND date >= $2 AND date <= $3
         )
         SELECT
           COUNT(*) FILTER (WHERE status <> 'cancelled')::int AS total_orders,
           (SELECT COUNT(*) FROM orders d WHERE d.site_id=ANY($1::int[]) AND d.status='delivered' AND d.delivered_at BETWEEN $2 AND $3)::int AS delivered_orders,
           (SELECT COUNT(*) FROM orders d WHERE d.site_id=ANY($1::int[]) AND d.status='delivered' AND d.delivered_at BETWEEN $2 AND $3 AND d.pickup_date IS NOT NULL)::int AS delivered_with_promise,
           (SELECT COUNT(*) FROM orders d WHERE d.site_id=ANY($1::int[]) AND d.status='delivered' AND d.delivered_at BETWEEN $2 AND $3 AND d.pickup_date IS NOT NULL
             AND (d.delivered_at AT TIME ZONE 'UTC' AT TIME ZONE $4)::date <= d.pickup_date::date)::int AS delivered_on_time,
           (SELECT COUNT(*) FROM orders live
             WHERE live.site_id = ANY($1::int[]) AND live.status NOT IN ('cancelled','delivered')
               AND live.pickup_date IS NOT NULL AND live.pickup_date::date < ($3::timestamp AT TIME ZONE 'UTC' AT TIME ZONE $4)::date)::int AS delayed_orders,
           COALESCE(SUM(total_amount) FILTER (WHERE status <> 'cancelled'), 0)::text AS order_value,
           COALESCE(SUM(LEAST(paid, total_amount)) FILTER (WHERE status <> 'cancelled'), 0)::text AS collected_order_value,
           COALESCE(SUM(GREATEST(total_amount - paid, 0)) FILTER (WHERE status <> 'cancelled'), 0)::text AS period_outstanding,
           COALESCE((SELECT SUM(GREATEST(live.total_amount - COALESCE((
             SELECT SUM(lp.amount) FROM payments lp WHERE lp.order_id = live.id
           ), 0), 0)) FROM orders live
             WHERE live.site_id = ANY($1::int[]) AND live.status <> 'cancelled'), 0)::text AS outstanding,
           COALESCE((SELECT SUM(p.amount) FROM payments p JOIN orders po ON po.id = p.order_id
             WHERE po.site_id = ANY($1::int[]) AND p.method IS DISTINCT FROM 'Client Credit' AND p.date >= $2 AND p.date <= $3 AND po.status <> 'cancelled'), 0)::text AS revenue,
           COALESCE((SELECT SUM(amount) FROM scoped_expenses), 0)::text AS expenses,
           COALESCE((SELECT SUM(amount) FROM scoped_expenses WHERE category=ANY($5::text[])), 0)::text AS fixed_costs,
           COALESCE((SELECT SUM(amount) FROM scoped_expenses WHERE category=ANY($6::text[])), 0)::text AS variable_costs,
           COALESCE((SELECT SUM(amount) FROM scoped_expenses WHERE NOT(category=ANY($5::text[]) OR category=ANY($6::text[]))),0)::text AS unclassified_costs,
           COALESCE(SUM(discount_amount) FILTER (WHERE status <> 'cancelled'), 0)::text AS discounts,
           (SELECT COUNT(*) FROM orders live WHERE live.site_id = ANY($1::int[]) AND live.status = 'received')::int AS received,
           (SELECT COUNT(*) FROM orders live WHERE live.site_id = ANY($1::int[]) AND live.status IN ('washing','stain_treatment'))::int AS washing,
           (SELECT COUNT(*) FROM orders live WHERE live.site_id = ANY($1::int[]) AND live.status = 'drying')::int AS drying,
           (SELECT COUNT(*) FROM orders live WHERE live.site_id = ANY($1::int[]) AND live.status = 'ironing')::int AS ironing,
           (SELECT COUNT(*) FROM orders live WHERE live.site_id = ANY($1::int[]) AND live.status = 'ready')::int AS ready,
           (SELECT COUNT(*) FROM orders live WHERE live.site_id = ANY($1::int[]) AND live.status = 'delivered'
             AND live.delivered_at >= $2 AND live.delivered_at <= $3)::int AS delivered,
           COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled,
           COUNT(*) FILTER (WHERE pickup_date IS NOT NULL)::int AS promised_date_coverage
         FROM scoped_orders`,
        [siteIds, start, now, timeZone, fixedCategories, variableCategories],
      ),
      pool.query(
        `SELECT
           COALESCE((SELECT SUM(p.amount) FROM payments p JOIN orders o ON o.id = p.order_id
             WHERE o.site_id = ANY($1::int[]) AND p.method IS DISTINCT FROM 'Client Credit' AND p.date >= $2 AND p.date < $3 AND o.status <> 'cancelled'), 0)::text AS revenue,
           COALESCE((SELECT SUM(e.amount) FROM expenditures e
             WHERE e.site_id = ANY($1::int[]) AND e.date >= $2 AND e.date < $3), 0)::text AS expenses,
           (SELECT COUNT(*) FROM orders o
             WHERE o.site_id = ANY($1::int[]) AND o.entry_date >= $2 AND o.entry_date < $3 AND o.status <> 'cancelled')::int AS orders`,
        [siteIds, previousStart, start],
      ),
      pool.query(
        `SELECT
           COUNT(mu.id)::int AS cycles,
           COUNT(*) FILTER (WHERE COALESCE(mu.weight_processed, 0) > 0)::int AS weighted_cycles,
           COALESCE(SUM(mu.weight_processed), 0)::text AS weight,
           COALESCE(SUM(mu.cycle_duration_minutes), 0)::int AS operating_minutes,
           COALESCE(SUM(m.capacity_kg), 0)::text AS cycle_capacity,
           (SELECT COUNT(*) FROM machines m2 WHERE m2.site_id = ANY($1::int[]) AND m2.status = 'active')::int AS active_machines
         FROM machine_usage mu
         JOIN machines m ON m.id = mu.machine_id
         WHERE mu.site_id = ANY($1::int[]) AND mu.usage_date >= $2 AND mu.usage_date <= $3`,
        [siteIds, start, now],
      ),
      pool.query(
        `SELECT
           (SELECT COUNT(*) FROM employees e WHERE e.site_id = ANY($1::int[]) AND e.status = 'active')::int AS active_employees,
           COUNT(*) FILTER (WHERE ea.action_type = 'order_delivered')::int AS completed_actions,
           COALESCE(SUM(ea.weight_kg), 0)::text AS tracked_weight,
           COALESCE((SELECT SUM(EXTRACT(EPOCH FROM (att.check_out_at - att.check_in_at)) / 3600)
             FROM employee_attendance att
             WHERE att.site_id = ANY($1::int[]) AND att.work_date >= $2 AND att.work_date <= $3
               AND att.check_in_at IS NOT NULL AND att.check_out_at IS NOT NULL), 0)::float8 AS paid_hours
         FROM employee_activities ea
         WHERE ea.site_id = ANY($1::int[]) AND ea.action_date >= $2 AND ea.action_date <= $3`,
        [siteIds, start, now],
      ),
      pool.query(
        `SELECT
           COUNT(DISTINCT grc.garment_item_id) FILTER (WHERE grc.returned_at BETWEEN $2 AND $3)::int AS returned_items,
           COUNT(DISTINCT grc.order_id) FILTER (WHERE qo.status='delivered' AND qo.delivered_at BETWEEN $2 AND $3)::int AS complaint_orders,
           COUNT(DISTINCT grc.order_id) FILTER (WHERE grc.status<>'rejected' AND qo.status='delivered' AND qo.delivered_at BETWEEN $2 AND $3)::int AS accepted_rework_orders
         FROM garment_return_cases grc JOIN orders qo ON qo.id=grc.order_id AND qo.site_id=grc.site_id
         WHERE grc.site_id = ANY($1::int[]) AND grc.returned_at <= $3`,
        [siteIds, start, now],
      ),
      pool.query(
        `SELECT
           (o.entry_date AT TIME ZONE 'UTC' AT TIME ZONE $3)::date::text AS business_date,
           EXTRACT(ISODOW FROM (o.entry_date AT TIME ZONE 'UTC' AT TIME ZONE $3))::int AS weekday,
           COUNT(*) FILTER (WHERE o.status <> 'cancelled')::int AS orders,
           COALESCE(SUM(o.total_amount) FILTER (WHERE o.status <> 'cancelled'), 0)::text AS order_value
         FROM orders o
         WHERE o.site_id = ANY($1::int[])
           AND o.status <> 'cancelled' AND o.entry_date >= $2 AND o.entry_date < $4
         GROUP BY (o.entry_date AT TIME ZONE 'UTC' AT TIME ZONE $3)::date, EXTRACT(ISODOW FROM (o.entry_date AT TIME ZONE 'UTC' AT TIME ZONE $3))
         ORDER BY business_date`,
        [siteIds, reportingDateRange(shiftReportingDate(endDay, -56), endDay, timeZone).start, timeZone, reportingDateRange(endDay, endDay, timeZone).start],
      ),
      pool.query(
        `SELECT
           s.id AS site_id,
           s.name AS site_name,
           COUNT(o.id) FILTER (WHERE o.status <> 'cancelled')::int AS orders,
           COUNT(o.id) FILTER (WHERE o.status = 'delivered')::int AS delivered_orders,
           COALESCE(SUM(o.total_amount) FILTER (WHERE o.status <> 'cancelled'), 0)::text AS order_value,
           COALESCE((SELECT SUM(p.amount)
             FROM payments p
             JOIN orders po ON po.id = p.order_id
             WHERE po.site_id = s.id AND p.method IS DISTINCT FROM 'Client Credit' AND p.date >= $2 AND p.date <= $3 AND po.status <> 'cancelled'), 0)::text AS revenue,
           COALESCE((SELECT SUM(e.amount)
             FROM expenditures e
             WHERE e.site_id = s.id AND e.date >= $2 AND e.date <= $3), 0)::text AS expenses
         FROM sites s
         LEFT JOIN orders o ON o.site_id = s.id AND o.entry_date >= $2 AND o.entry_date <= $3
         WHERE s.id = ANY($1::int[]) AND s.is_active = TRUE
         GROUP BY s.id, s.name
         ORDER BY s.name`,
        [organisationSiteIds, start, now],
      ),
      pool.query(
        `SELECT
           COALESCE(SUM(ABS(COALESCE(uc.corrected_quantity,im.quantity)) * im.unit_cost),0)::text AS product_cost,
           COALESCE(SUM(ABS(COALESCE(uc.corrected_quantity,im.quantity)) * im.unit_cost) FILTER (WHERE pc.status = 'completed'),0)::text AS completed_product_cost,
           COALESCE(SUM(ABS(COALESCE(uc.corrected_quantity,im.quantity)) * im.unit_cost) FILTER (WHERE pc.status IS NOT NULL AND pc.status <> 'completed'),0)::text AS in_progress_product_cost,
           COALESCE(SUM(ABS(COALESCE(uc.corrected_quantity,im.quantity)) * im.unit_cost) FILTER (WHERE im.production_cycle_id IS NULL),0)::text AS unassigned_product_cost,
           COUNT(DISTINCT im.production_cycle_id) FILTER (WHERE pc.status = 'completed')::int AS costed_cycles,
           COUNT(DISTINCT im.production_cycle_id) FILTER (WHERE pc.status IS NOT NULL AND pc.status <> 'completed')::int AS in_progress_costed_cycles,
           COALESCE((SELECT SUM(completed_cycles.total_weight_kg)
             FROM (SELECT DISTINCT pc2.id, pc2.total_weight_kg
               FROM inventory_movements im2
               JOIN production_cycles pc2 ON pc2.id=im2.production_cycle_id AND pc2.site_id=im2.site_id
               WHERE im2.site_id=ANY($1::int[]) AND im2.movement_type='consumption'
                 AND im2.created_at >= $2 AND im2.created_at <= $3 AND pc2.status='completed') completed_cycles),0)::text AS completed_cycle_weight
         FROM inventory_movements im
         LEFT JOIN inventory_unit_corrections uc ON uc.movement_id=im.id
         LEFT JOIN production_cycles pc ON pc.id = im.production_cycle_id AND pc.site_id = im.site_id
         WHERE im.site_id = ANY($1::int[]) AND im.movement_type='consumption'
           AND im.created_at >= $2 AND im.created_at <= $3`,
        [siteIds, start, now],
      ),
    ]);

    const current = ordersResult.rows[0];
    const previous = previousResult.rows[0];
    const machine = machineResult.rows[0];
    const team = teamResult.rows[0];
    const quality = qualityResult.rows[0];
    const inventoryCosts = inventoryCostResult.rows[0] || {};
    const number = (value: unknown) => Number(value || 0);
    const delta = (currentValue: number, previousValue: number) =>
      previousValue > 0 ? ((currentValue - previousValue) / previousValue) * 100 : null;

    const revenue = number(current.revenue);
    const expenses = number(current.expenses);
    const fixedCosts = number(current.fixed_costs);
    const variableCosts = number(current.variable_costs);
    const productConsumptionCost = number(inventoryCosts.product_cost);
    const completedProductConsumptionCost = number(inventoryCosts.completed_product_cost);
    const inProgressProductConsumptionCost = number(inventoryCosts.in_progress_product_cost);
    const unassignedProductConsumptionCost = number(inventoryCosts.unassigned_product_cost);
    const costedCycles = number(inventoryCosts.costed_cycles);
    const inProgressCostedCycles = number(inventoryCosts.in_progress_costed_cycles);
    const profitAfterProductCosts = cashResult(revenue, expenses, productConsumptionCost, costBasis);
    const marginAfterProductCostsPct = revenue > 0 && expenses > 0 ? (profitAfterProductCosts / revenue) * 100 : null;
    const contribution = revenue - variableCosts - (costBasis === "separate" ? productConsumptionCost : 0);
    const contributionMarginRatio = revenue > 0 ? contribution / revenue : 0;
    const breakEvenRevenue = fixedCosts > 0 && contributionMarginRatio > 0 && number(current.unclassified_costs) === 0 ? fixedCosts / contributionMarginRatio : null;
    const totalOrders = number(current.total_orders);
    const loadEfficiency = number(machine.cycle_capacity) > 0 ? (number(machine.weight) / number(machine.cycle_capacity)) * 100 : null;
    const productCostPerCycle = costedCycles > 0 ? completedProductConsumptionCost / costedCycles : null;
    const productCostPerKg = number(inventoryCosts.completed_cycle_weight) > 0
      ? completedProductConsumptionCost / number(inventoryCosts.completed_cycle_weight)
      : null;
    const productivityPerHour = number(team.paid_hours) > 0 ? number(current.delivered_orders) / number(team.paid_hours) : null;
    const qualityIncidents = number(quality.accepted_rework_orders);
    const qualityRate = number(current.delivered_orders) > 0
      ? Math.max(0, 100 - (qualityIncidents / number(current.delivered_orders)) * 100)
      : null;
    const collectionRate = number(current.order_value) > 0
      ? (number(current.collected_order_value) / number(current.order_value)) * 100
      : null;
    const onTimeDeliveryRate = number(current.delivered_with_promise) > 0
      ? (number(current.delivered_on_time) / number(current.delivered_with_promise)) * 100
      : null;
    const firstTimeSuccessRate = number(current.delivered_orders) > 0
      ? Math.max(0, 100 - (number(quality.accepted_rework_orders) / number(current.delivered_orders)) * 100)
      : null;
    const complaintRate = number(current.delivered_orders) > 0
      ? (number(quality.complaint_orders) / number(current.delivered_orders)) * 100
      : null;

    const retentionResult = await pool.query(
      `WITH previous_customers AS (
         SELECT DISTINCT customer_id
         FROM orders
         WHERE site_id = ANY($1::int[]) AND entry_date >= $2 AND entry_date < $3 AND status <> 'cancelled'
       ), retained_customers AS (
         SELECT DISTINCT o.customer_id
         FROM orders o
         JOIN previous_customers pc ON pc.customer_id = o.customer_id
         WHERE o.site_id = ANY($1::int[]) AND o.entry_date >= $3 AND o.entry_date <= $4 AND o.status <> 'cancelled'
       )
       SELECT
         (SELECT COUNT(*) FROM previous_customers)::int AS previous_customers,
         (SELECT COUNT(*) FROM retained_customers)::int AS retained_customers`,
      [siteIds, previousStart, start, now],
    );
    const retention = retentionResult.rows[0] || {};
    const retentionRate = number(retention.previous_customers) > 0
      ? (number(retention.retained_customers) / number(retention.previous_customers)) * 100
      : null;

    const coverageSignals = [
      totalOrders > 0,
      number(current.promised_date_coverage) >= Math.max(1, totalOrders * 0.7),
      number(machine.cycles) > 0 && number(machine.weighted_cycles) >= number(machine.cycles) * 0.7,
      number(team.paid_hours) > 0,
      expenses > 0,
    ];
    const confidenceScore = Math.round((coverageSignals.filter(Boolean).length / coverageSignals.length) * 100);
    const confidenceLevel = confidenceScore >= 80 ? "high" : confidenceScore >= 40 ? "partial" : "insufficient";
    const observed = new Map(forecastResult.rows.map(row => [String(row.business_date), row]));
    const forecastHistory: { date: string; weekday: number; orders: number; orderValue: number }[] = [];
    for (let date = forecastResult.rows[0]?.business_date; date && date < endDay; date = shiftReportingDate(date, 1)) {
      const row = observed.get(date);
      forecastHistory.push({ date, weekday: new Date(date).getUTCDay() || 7, orders: number(row?.orders), orderValue: number(row?.order_value) });
    }
    const recentCutoff = shiftReportingDate(endDay, -14);
    const earlierCutoff = shiftReportingDate(endDay, -28);
    const recentOrders = forecastHistory
      .filter((row) => row.date >= recentCutoff)
      .reduce((sum, row) => sum + row.orders, 0);
    const earlierOrders = forecastHistory
      .filter((row) => row.date >= earlierCutoff && row.date < recentCutoff)
      .reduce((sum, row) => sum + row.orders, 0);
    const trendFactor = earlierOrders > 0 ? Math.min(1.3, Math.max(0.7, recentOrders / earlierOrders)) : 1;
    const forecast = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(shiftReportingDate(endDay, index + 1));
      const weekday = date.getUTCDay() || 7;
      const comparable = forecastHistory.filter((row) => row.weekday === weekday);
      const predictedOrders = comparable.length
        ? Math.max(0, Math.round((comparable.reduce((sum, row) => sum + row.orders, 0) / comparable.length) * trendFactor))
        : null;
      const averageOrderValue = comparable.reduce((sum, row) => sum + row.orderValue, 0)
        / Math.max(1, comparable.reduce((sum, row) => sum + row.orders, 0));
      return {
        date: date.toISOString().slice(0, 10),
        orders: predictedOrders,
        revenue: predictedOrders == null ? null : Math.round(predictedOrders * averageOrderValue),
      };
    });
    const forecastCoverageDays = forecastHistory.filter((row) => row.orders > 0).length;
    const siteBenchmarks = benchmarkResult.rows.map((row) => {
      const siteRevenue = number(row.revenue);
      const siteExpenses = number(row.expenses);
      const siteOrders = number(row.orders);
      return {
        siteId: number(row.site_id),
        siteName: row.site_name,
        orders: siteOrders,
        deliveredOrders: number(row.delivered_orders),
        revenue: siteRevenue,
        expenses: siteExpenses,
        profit: siteRevenue - siteExpenses,
        marginPct: siteRevenue > 0 && siteExpenses > 0 ? ((siteRevenue - siteExpenses) / siteRevenue) * 100 : null,
        averageOrderValue: siteOrders > 0 ? number(row.order_value) / siteOrders : null,
        completionRate: siteOrders > 0 ? (number(row.delivered_orders) / siteOrders) * 100 : null,
      };
    });
    const projectedOrders = forecast.reduce((sum, day) => sum + number(day.orders), 0);
    const forecastAverage = projectedOrders / Math.max(1, forecast.filter((day) => day.orders != null).length);
    const historicalDailyAverage = forecastHistory.length
      ? forecastHistory.reduce((sum, row) => sum + row.orders, 0) / forecastHistory.length
      : 0;
    const demandSpikeDays = forecast
      .filter((day) => day.orders != null && historicalDailyAverage > 0 && number(day.orders) >= historicalDailyAverage * 1.25)
      .map((day) => day.date);
    const outstandingRatio = number(current.order_value) > 0
      ? (number(current.period_outstanding) / number(current.order_value)) * 100
      : null;
    const discountRatio = number(current.order_value) > 0
      ? (number(current.discounts) / number(current.order_value)) * 100
      : null;
    const marginPct = revenue > 0 && expenses > 0 ? ((revenue - expenses) / revenue) * 100 : null;
    const predictiveAlerts: Array<{
      code: string;
      severity: "high" | "medium" | "low";
      value: number;
      evidence: Record<string, number | string | string[] | null>;
      href: string;
    }> = [];

    if (number(current.delayed_orders) > 0) {
      predictiveAlerts.push({
        code: "delivery_risk",
        severity: "high",
        value: number(current.delayed_orders),
        evidence: { delayedOrders: number(current.delayed_orders) },
        href: "/orders?status=active",
      });
    }
    if (forecastCoverageDays >= 14 && demandSpikeDays.length > 0) {
      predictiveAlerts.push({
        code: "demand_spike",
        severity: demandSpikeDays.length >= 3 ? "high" : "medium",
        value: demandSpikeDays.length,
        evidence: {
          days: demandSpikeDays,
          projectedDailyAverage: Math.round(forecastAverage * 10) / 10,
          historicalDailyAverage: Math.round(historicalDailyAverage * 10) / 10,
        },
        href: "/orders?period=week",
      });
    }
    if (outstandingRatio != null && outstandingRatio >= 25) {
      predictiveAlerts.push({
        code: "collection_pressure",
        severity: outstandingRatio >= 50 ? "high" : "medium",
        value: number(current.period_outstanding),
        evidence: { outstandingRatio: Math.round(outstandingRatio * 10) / 10 },
        href: "/payments?view=history",
      });
    }
    if (marginPct != null && marginPct < 10) {
      predictiveAlerts.push({
        code: "margin_pressure",
        severity: marginPct < 0 ? "high" : "medium",
        value: Math.round(marginPct * 10) / 10,
        evidence: { marginPct: Math.round(marginPct * 10) / 10, revenue, expenses },
        href: "/expenses",
      });
    }
    if (discountRatio != null && discountRatio >= 5) {
      predictiveAlerts.push({
        code: "discount_leakage",
        severity: discountRatio >= 10 ? "high" : "medium",
        value: number(current.discounts),
        evidence: { discountRatio: Math.round(discountRatio * 10) / 10 },
        href: "/orders?discounted=true",
      });
    }
    if (loadEfficiency != null && number(machine.cycles) >= 3 && loadEfficiency < 60) {
      predictiveAlerts.push({
        code: "machine_underload",
        severity: loadEfficiency < 40 ? "high" : "medium",
        value: Math.round(loadEfficiency * 10) / 10,
        evidence: { loadEfficiency: Math.round(loadEfficiency * 10) / 10, cycles: number(machine.cycles) },
        href: "/machines",
      });
    }
    if (qualityRate != null && totalOrders >= 5 && qualityRate < 95) {
      predictiveAlerts.push({
        code: "quality_risk",
        severity: qualityRate < 90 ? "high" : "medium",
        value: Math.round(qualityRate * 10) / 10,
        evidence: { qualityRate: Math.round(qualityRate * 10) / 10, incidents: qualityIncidents },
        href: "/pilotage?view=quality",
      });
    }
    predictiveAlerts.sort((a, b) => {
      const rank = { high: 3, medium: 2, low: 1 };
      return rank[b.severity] - rank[a.severity];
    });

    res.json({
      period,
      range: { start, end: now, timeZone },
      costBasis,
      fixedCategories, variableCategories,
      expenseCoverage: expenses > 0,
      metrics: {
        revenue,
        expenses,
        profit: revenue - expenses,
        marginPct,
        productConsumptionCost,
        completedProductConsumptionCost,
        inProgressProductConsumptionCost,
        unassignedProductConsumptionCost,
        profitAfterProductCosts,
        marginAfterProductCostsPct,
        productCostPerCycle,
        productCostPerKg,
        costedCycles,
        inProgressCostedCycles,
        inventoryCostCoverage: costedCycles > 0,
        orders: totalOrders,
        deliveredOrders: number(current.delivered_orders),
        delayedOrders: number(current.delayed_orders),
        outstandingPayments: number(current.outstanding),
        periodOutstandingPayments: number(current.period_outstanding),
        orderValue: number(current.order_value),
        discounts: number(current.discounts),
        revenueDeltaPct: delta(revenue, number(previous.revenue)),
        expenseDeltaPct: delta(expenses, number(previous.expenses)),
        orderDeltaPct: delta(totalOrders, number(previous.orders)),
        fixedCosts,
        unclassifiedCosts: number(current.unclassified_costs),
        variableCosts,
        contributionMarginRatio: expenses > 0 && number(current.unclassified_costs) === 0 && revenue > 0 ? contributionMarginRatio * 100 : null,
        breakEvenRevenue,
        machineCycles: number(machine.cycles),
        machineWeight: number(machine.weight),
        machineOperatingMinutes: number(machine.operating_minutes),
        activeMachines: number(machine.active_machines),
        machineLoadEfficiency: loadEfficiency,
        activeEmployees: number(team.active_employees),
        paidHours: number(team.paid_hours),
        completedActions: number(team.completed_actions),
        productivityPerHour,
        returnedItems: number(quality.returned_items),
        qualityRate,
        collectionRate,
        onTimeDeliveryRate,
        firstTimeSuccessRate,
        complaintRate,
        retentionRate,
        retentionCustomers: number(retention.retained_customers),
        retentionBaseCustomers: number(retention.previous_customers),
        revenueCoverage: 100,
        collectionCoverage: totalOrders > 0 ? 100 : 0,
        orderCoverage: 100,
        onTimeCoverage: number(current.delivered_orders) > 0 ? (number(current.delivered_with_promise) / number(current.delivered_orders)) * 100 : 0,
        qualityCoverage: number(current.delivered_orders) > 0 ? 100 : 0,
        productivityCoverage: number(team.paid_hours) > 0,
        retentionCoverage: number(retention.previous_customers) > 0,
      },
      stages: [
        { key: "received", count: number(current.received) },
        { key: "washing", count: number(current.washing) },
        { key: "drying", count: number(current.drying) },
        { key: "ironing", count: number(current.ironing) },
        { key: "ready", count: number(current.ready) },
        { key: "delivered", count: number(current.delivered) },
      ],
      forecast: {
        days: forecast,
        coverageDays: forecastCoverageDays,
        confidence: forecastCoverageDays >= 28 ? "high" : forecastCoverageDays >= 14 ? "partial" : "insufficient",
        method: "weekday_average_56d_with_14d_trend",
      },
      siteBenchmarks,
      predictiveIntelligence: {
        alerts: predictiveAlerts,
        generatedAt: now,
        forecastEligible: forecastCoverageDays >= 14,
        signalsEvaluated: 7,
        methodology: "explainable_threshold_rules_v1",
      },
      confidence: {
        level: confidenceLevel,
        score: confidenceScore,
        coverage: {
          promisedDates: totalOrders > 0 ? (number(current.promised_date_coverage) / totalOrders) * 100 : 0,
          machineWeights: number(machine.cycles) > 0 ? (number(machine.weighted_cycles) / number(machine.cycles)) * 100 : 0,
          attendanceHours: number(team.paid_hours) > 0,
          expenseRecords: expenses > 0,
        },
      },
    });
  });

  app.get("/api/analytics/waste", isAuthenticated, async (req: any, res) => {
    const alerts = await storage.getWasteAlerts(scopedSites(req), reportingTimeZone(req));
    res.json(alerts);
  });

  app.get("/api/analytics/performance-score", isAuthenticated, async (req: any, res) => {
    const score = await storage.getPerformanceScore(scopedSites(req));
    res.json(score);
  });

  app.get("/api/analytics/production-delays", isAuthenticated, async (req: any, res) => {
    const delays = await storage.getProductionDelays(scopedSites(req));
    res.json(delays);
  });

  // Starter sees only a scoped count; the detailed customer analysis remains premium.
  app.get("/api/analytics/customer-follow-up-summary", isAuthenticated, async (req: any, res) => {
    const data = await storage.getCustomerBehaviorAnalytics("month", scopedSites(req), reportingTimeZone(req));
    res.json(customerFollowUpSummary(data));
  });

  app.get("/api/analytics/customer-behavior", isAuthenticated, async (req: any, res) => {
    const period = (req.query.period as string) || "month";
    const data = await storage.getCustomerBehaviorAnalytics(period, scopedSites(req), reportingTimeZone(req));
    res.json(data);
  });

  app.get("/api/analytics/storage-occupancy", isAuthenticated, async (req: any, res) => {
    const data = await storage.getStorageOccupancyAlerts(scopedSites(req));
    res.json(data);
  });

  app.get("/api/analytics/advanced", isAuthenticated, async (req: any, res) => {
    const planSlug = await effectivePlanSlug(req);
    if (!((await saasRequestEnabled(req)) ? ["pro", "business"] : ["business", "enterprise"]).includes(planSlug)) {
      return res.status(403).json({ message: "Business plan required for advanced analytics" });
    }
    const period = (req.query.period as string) || "month";
    const data = await storage.getAdvancedAnalytics(period, scopedSites(req), planSlug, await financialZone(req));
    res.json(data);
  });

  // ─── Business Settings (Prompt A) ───────────────────────────────────────────

  app.get("/api/settings", isAuthenticated, async (req, res) => {
    try {
      const settingsOwnerId = await effectiveSettingsOwnerId(req);
      const plan = await effectivePlanSlug(req, settingsOwnerId);
      res.json(await storage.getSettings(settingsOwnerId, plan));
    } catch (err) {
      res.status(500).json({ message: "Failed to fetch settings" });
    }
  });

  app.put("/api/settings", isAuthenticated, async (req, res) => {
    try {
      const organisation = await requireOwnerOrganisation(req, res);
      if (!organisation) return;
      const userId = (req.session as any).userId;
      const parsed = insertBusinessSettingsSchema.partial().safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid settings", errors: parsed.error.flatten() });
      }
      const plan = await effectivePlanSlug(req, userId);
      if (plan === "starter" && Object.keys(parsed.data).some(key => !STARTER_SETTINGS_FIELDS.includes(key))) {
        return res.status(403).json({ code: "SAAS_CUSTOMIZATION_REQUIRED", message: "Receipt customization requires Pro or Business." });
      }
      if (parsed.data.receiptQrCodeBase64) {
        const allowedQrImage = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
        if (!allowedQrImage.test(parsed.data.receiptQrCodeBase64) || parsed.data.receiptQrCodeBase64.length > 700_000) {
          return res.status(400).json({ message: "Invalid QR code image" });
        }
      }
      if (parsed.data.receiptQrCodeTarget) {
        try {
          const qrTarget = new URL(parsed.data.receiptQrCodeTarget);
          if (!["http:", "https:"].includes(qrTarget.protocol)) throw new Error("Unsupported protocol");
        } catch {
          return res.status(400).json({ message: "Invalid QR code destination" });
        }
      }
      const settings = await db.transaction(async (tx) => {
        const updated = await storage.upsertSettings(userId, parsed.data, tx);
        if (parsed.data.loyaltyProgramEnabled === true) {
          const { loyaltyProgram } = await import("@shared/schema");
          await tx.insert(loyaltyProgram).values({ organisationId: organisation.id })
            .onConflictDoNothing();
        }
        await recordSecurityAudit({
          req,
          organisationId: organisation.id,
          action: "settings.updated",
          targetType: "business_settings",
          targetId: userId,
          beforeState: { state: "existing" },
          afterState: { changedFields: Object.keys(parsed.data).filter((field) => field !== "logoBase64") },
        }, tx);
        return updated;
      });
      res.json(standardSaasSettings(settings, plan));
    } catch (err) {
      res.status(500).json({ message: "Failed to save settings" });
    }
  });

  // ─── Multi-Site Routes (Prompt B) ────────────────────────────────────────────

  app.get("/api/sites", isAuthenticated, async (req, res) => {
    try {
      const userId = (req.session as any).userId;
      const org = await storage.getOrganisationByOwner(userId);
      if (!org) return res.json([]);
      const siteList = await storage.getSites(org.id);
      res.json(siteList);
    } catch (err) {
      res.status(500).json({ message: "Failed to fetch sites" });
    }
  });

  app.post("/api/sites", isAuthenticated, async (req, res) => {
    try {
      const userId = (req.session as any).userId;
      let org = await storage.getOrganisationByOwner(userId);
      if (!org) {
        return res.status(403).json({ message: "Only organisation owners can create sites" });
      }
      const raw = pickSiteUpdate(req.body);
      if (!raw.name?.trim()) return res.status(400).json({ message: "Site name is required" });
      const site = await storage.createSite(org.id, {
        name: raw.name.trim(),
        address: raw.address ?? "",
        city: raw.city ?? "",
        phone: raw.phone ?? "",
      });
      res.status(201).json(site);
    } catch (err) {
      res.status(500).json({ message: "Failed to create site" });
    }
  });

  app.put("/api/sites/:id", isAuthenticated, async (req, res) => {
    try {
      if (!(await canManageSite(req, Number(req.params.id)))) return res.status(403).json({ message: "Forbidden" });
      const raw = pickSiteUpdate(req.body);
      if (!raw.name?.trim()) return res.status(400).json({ message: "Site name is required" });
      const data = {
        name: raw.name.trim(),
        address: raw.address ?? "",
        city: raw.city ?? "",
        phone: raw.phone ?? "",
      };
      const updated = await storage.updateSite(Number(req.params.id), data);
      if (!updated) return res.status(404).json({ message: "Site not found" });
      res.json(updated);
    } catch (err: any) {
      console.error("Failed to update site:", err);
      res.status(500).json({ message: "Failed to update site" });
    }
  });

  app.delete("/api/sites/:id", isAuthenticated, async (req, res) => {
    try {
      if (await saasRequestEnabled(req)) return res.status(409).json({ code: "USE_SCHEDULED_CHANGE", message: "Schedule site removal in the subscription page; historical sites are preserved." });
      const userId = (req.session as any).userId;
      const org = await storage.getOrganisationByOwner(userId);
      if (!(await canManageSite(req, Number(req.params.id)))) return res.status(403).json({ message: "Forbidden" });
      if (org) {
        const siteList = await storage.getSites(org.id);
        if (siteList.length <= 1) return res.status(400).json({ message: "Cannot delete your only site" });
      }
      const deleted = await storage.deleteSite(Number(req.params.id));
      if (!deleted) return res.status(404).json({ message: "Site not found" });
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ message: "Failed to delete site" });
    }
  });

  app.get("/api/sites/:id/members", isAuthenticated, async (req, res) => {
    try {
      if (!(await canManageSite(req, Number(req.params.id)))) return res.status(403).json({ message: "Forbidden" });
      const members = await storage.getSiteMembers(Number(req.params.id));
      res.json(members);
    } catch (err) {
      res.status(500).json({ message: "Failed to fetch members" });
    }
  });

  app.patch("/api/sites/:id/members/:userId/role", isAuthenticated, async (req, res) => {
    try {
      const siteId = Number(req.params.id);
      if (!(await canManageSite(req, siteId))) return res.status(403).json({ message: "Forbidden" });
      const { role, accessProfile } = teamAssignment.parse(req.body);
      const organisation = await storage.getOrganisationByOwner((req.session as any).userId);
      if (organisation?.ownerId === req.params.userId) {
        return res.status(400).json({ message: "The organisation owner role cannot be changed" });
      }
      const site = await storage.getSite(siteId);
      if (!site) return res.status(404).json({ message: "Site not found" });
      const previousRole = await storage.getUserSiteRole(req.params.userId as string, siteId);
      const updated = await db.transaction(async (tx) => {
        const member = await storage.updateSiteMemberRole(siteId, req.params.userId as string, role, tx, accessProfile);
        if (!member) return undefined;
        await recordSecurityAudit({
          req,
          organisationId: site.organisationId,
          siteId,
          action: "staff.role_updated",
          targetType: "site_member",
          targetId: req.params.userId as string,
          beforeState: { role: previousRole },
          afterState: { role, accessProfile },
        }, tx);
        return member;
      });
      if (!updated) return res.status(404).json({ message: "Member not found" });
      res.json(updated);
    } catch (err) {
      if (err instanceof z.ZodError) return res.status(400).json({ message: "Invalid role or access profile" });
      res.status(500).json({ message: "Failed to update role" });
    }
  });

  app.delete("/api/sites/:id/members/:userId", isAuthenticated, async (req, res) => {
    try {
      const siteId = Number(req.params.id);
      if (!(await canManageSite(req, siteId))) return res.status(403).json({ message: "Forbidden" });
      const organisation = await storage.getOrganisationByOwner((req.session as any).userId);
      if (organisation?.ownerId === req.params.userId) {
        return res.status(400).json({ message: "The organisation owner cannot be removed" });
      }
      const site = await storage.getSite(siteId);
      if (!site) return res.status(404).json({ message: "Site not found" });
      const previousRole = await storage.getUserSiteRole(req.params.userId as string, siteId);
      const removed = await db.transaction(async (tx) => {
        const didRemove = await storage.removeSiteMember(siteId, req.params.userId as string, tx);
        if (!didRemove) return false;
        await recordSecurityAudit({
          req,
          organisationId: site.organisationId,
          siteId,
          action: "staff.removed",
          targetType: "site_member",
          targetId: req.params.userId as string,
          beforeState: { role: previousRole },
          afterState: { removed: true },
        }, tx);
        return true;
      });
      if (!removed) return res.status(404).json({ message: "Member not found" });
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ message: "Failed to remove member" });
    }
  });

  // Invitations
  app.post("/api/invitations", isAuthenticated, async (req, res) => {
    try {
      const userId = (req.session as any).userId;
      const org = await requireOwnerOrganisation(req, res);
      if (!org) return;
      const invitation = newTeamInvitation.safeParse(req.body);
      if (!invitation.success) return res.status(400).json({ message: invitation.error.issues[0].message });
      const { siteId, role } = invitation.data;
      if (!(await canManageSite(req, siteId))) return res.status(403).json({ message: "Forbidden" });
      const inv = await db.transaction(async (tx) => {
        const created = await storage.createInvitation({ ...invitation.data, organisationId: org.id, invitedBy: userId }, tx);
        await recordSecurityAudit({
          req,
          organisationId: org.id,
          siteId,
          action: "invitation.created",
          targetType: "site_invitation",
          targetId: created.id,
          afterState: { role, accessProfile: created.accessProfile, status: created.status },
        }, tx);
        return created;
      });
      const baseUrl = `${req.protocol}://${req.get("host")}`;
      res.status(201).json({ ...inv, invitationLink: `${baseUrl}/join/${inv.token}` });
    } catch (err) {
      res.status(500).json({ message: "Failed to create invitation" });
    }
  });

  app.get("/api/invitations/pending", isAuthenticated, async (req, res) => {
    try {
      const userId = (req.session as any).userId;
      const org = await requireOwnerOrganisation(req, res);
      if (!org) return;
      const invitations = await storage.getPendingInvitations(org.id);
      res.json(invitations);
    } catch (err) {
      res.status(500).json({ message: "Failed to fetch invitations" });
    }
  });

  app.delete("/api/invitations/:id", isAuthenticated, async (req, res) => {
    try {
      const org = await requireOwnerOrganisation(req, res);
      if (!org) return;
      const invitationId = Number(req.params.id);
      if (!Number.isInteger(invitationId) || invitationId <= 0) {
        return res.status(400).json({ message: "A valid invitation is required" });
      }
      const revoked = await db.transaction(async (tx) => {
        const didRevoke = await storage.revokeInvitation(invitationId, org.id, tx);
        if (!didRevoke) return false;
        await recordSecurityAudit({
          req,
          organisationId: org.id,
          action: "invitation.revoked",
          targetType: "site_invitation",
          targetId: invitationId,
          beforeState: { status: "pending" },
          afterState: { status: "expired" },
        }, tx);
        return true;
      });
      if (!revoked) return res.status(404).json({ message: "Invitation not found" });
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ message: "Failed to revoke invitation" });
    }
  });

  app.get("/api/invitations/join/:token", async (req, res) => {
    try {
      const inv = await storage.getInvitationByToken(req.params.token);
      if (!inv) return res.status(404).json({ message: "Invitation not found or expired" });
      const { notificationPhone, ...invitation } = inv;
      res.json(invitation);
    } catch (err) {
      res.status(500).json({ message: "Failed to fetch invitation" });
    }
  });

  app.post("/api/invitations/accept/:token", isAuthenticated, async (req, res) => {
    try {
      const userId = (req.session as any).userId;
      const result = await storage.acceptInvitation(req.params.token as string, userId);
      if (!result) return res.status(400).json({ message: "Invalid, expired, or already accepted invitation" });
      (req.session as any).currentSiteId = result.siteId;
      await new Promise<void>((resolve, reject) =>
        req.session.save((err) => (err ? reject(err) : resolve()))
      );
      const { notificationPhone, ...invitation } = result;
      res.json({ success: true, invitation });
    } catch (err) {
      if (err instanceof Error && err.message === "CROSS_ORGANISATION_INVITATION") {
        return res.status(409).json({ message: "A staff account cannot be moved between organisations by accepting an invitation." });
      }
      if (err instanceof Error && err.message === "OWNER_ACCOUNT_CANNOT_ACCEPT_STAFF_INVITATION") {
        return res.status(409).json({ message: "Owner accounts cannot be converted to staff. Use a different email for staff access." });
      }
      if (err instanceof Error && err.message === "INVITATION_IDENTIFIER_MISMATCH") {
        return res.status(403).json({ message: "This invitation is for a different email or phone number." });
      }
      res.status(500).json({ message: "Failed to accept invitation" });
    }
  });

  // Switch site
  app.post("/api/auth/switch-site", isAuthenticated, async (req, res) => {
    try {
      const userId = (req.session as any).userId;
      const { siteId } = req.body;
      const resolvedSiteId = siteId != null ? Number(siteId) : null;
      if (resolvedSiteId !== null && !(await canAccessSite(req, resolvedSiteId))) {
        return res.status(403).json({ message: "Forbidden" });
      }
      await storage.switchSite(userId, resolvedSiteId);
      (req.session as any).currentSiteId = resolvedSiteId;
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ message: "Failed to switch site" });
    }
  });

  return httpServer;
}
