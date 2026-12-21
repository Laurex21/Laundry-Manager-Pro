import { selectedTeamSite } from "../../lib/team-access-policy";
import type { TeamProfile } from "@shared/team-access";
import { passwordResetTokens } from "@shared/models/auth";
import { adminResetTokenMatchesEmail, adminResetTargetExcluded, adminResetLockedTargetMatches } from "../../lib/admin-password-reset";
import { createSalesRegistrationUser, completeSalesRegistration, SalesReferralError } from "../../lib/sales-referrals";
import { normalizeLoginEmail } from "@shared/login-email";
import { normalizeLoginIdentifier } from "@shared/login-identifier";
import { matchingInvitationCredential } from "@shared/team-invitation";
import { registrationJourney, recordAcquisitionRegistration } from "../../lib/acquisition";
import { saasOrganisationAccessEnabled, saasAccessEnabled, saasEnabled, saasOrganisationEnabled, saasStore, saasForOrganisation } from "../../lib/saas-runtime";
import type { Express, RequestHandler } from "express";
import { authStorage } from "./storage";
import { isAuthenticated } from "./replitAuth";
import { storage } from "../../storage";
import { db, pool } from "../../db";
import { organisations, siteMembers, sites } from "@shared/schema";
import { and, eq, isNull } from "drizzle-orm";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { ReplitConnectors } from "@replit/connectors-sdk";
import { rateLimit, loginRateLimits } from "../../lib/rate-limit";
import {
  CURRENT_LEGAL_DOCUMENTS,
  clientIp,
  getCurrentLegalAcceptanceStatus,
  recordCurrentLegalAcceptance,
} from "../../lib/legal";
import { isActivePlatformAdmin } from "../../lib/platform-admin-routes";
import { StorefrontService } from "../../lib/storefront-service";

async function getOrganisationOwnerId(organisationId: number | null): Promise<string | null> {
  if (!organisationId) return null;
  const [org] = await db.select({ ownerId: organisations.ownerId }).from(organisations).where(eq(organisations.id, organisationId));
  return org?.ownerId ?? null;
}

async function isOrganisationOwnerUser(user: { id: string; organisationId: number | null; userType?: string | null }): Promise<boolean> {
  const ownerId = await getOrganisationOwnerId(user.organisationId);
  return user.userType !== "staff" && (!ownerId || ownerId === user.id);
}

async function buildUserResponse(userId: string, sessionSiteId?: number | null) {
  const user = await authStorage.getUser(userId);
  if (!user) return null;
  const orgOwnerId = await getOrganisationOwnerId(user.organisationId);
  const isOrgOwner = user.userType !== "staff" && (!orgOwnerId || orgOwnerId === userId);
  const subscriptionOwnerId = isOrgOwner ? userId : orgOwnerId;
  const sub = subscriptionOwnerId ? await storage.getUserSubscription(subscriptionOwnerId) : null;
  const saas = saasAccessEnabled() && user.organisationId ? await saasForOrganisation(user.organisationId,user.id) : null;
  const planSlug = saas?.plan ?? sub?.plan?.slug ?? "starter";

  // Determine effective role: check if user is the org owner or a site member
  let accessProfile: TeamProfile | null = null;
  let siteId = sessionSiteId === undefined ? user.currentSiteId : sessionSiteId;
  let agencyAccessRevoked = false;
  let allSites: any[] = [];
  let effectiveRole = isOrgOwner ? "owner" : "custom";
  if (user.organisationId) {
    if (!isOrgOwner) {
      // User is not the org owner — find their highest-priority site member role
      const memberships = await db
        .select({
          id: siteMembers.id,
          siteId: siteMembers.siteId,
          role: siteMembers.role, accessProfile: siteMembers.accessProfile, name: sites.name,
        })
        .from(siteMembers)
        .innerJoin(sites, eq(siteMembers.siteId, sites.id))
        .where(and(
          eq(siteMembers.userId, userId),
          eq(sites.organisationId, user.organisationId), eq(sites.isActive, true),
        ));
      agencyAccessRevoked = memberships.length === 0;
      if (!memberships.some(member => member.siteId === siteId)) siteId = null;
      allSites = memberships.map(member => ({ id: member.siteId, name: member.name, role: member.role }));
      const selected = selectedTeamSite(memberships, siteId);
      if (selected) {
        siteId = selected.siteId;
        effectiveRole = selected.role;
        accessProfile = selected.accessProfile;
      } else if (memberships.length > 0) {
        // Priority: manager > operator (owners are handled above)
        if (memberships.some(m => m.role === "manager")) effectiveRole = "manager";
        else effectiveRole = "operator";
        // Use role from current site if available
        if (siteId) {
          const currentMembership = memberships.find(m => m.siteId === siteId);
          if (currentMembership) effectiveRole = currentMembership.role;
        }
      }
    }
  }

  let currentSite = null;
  if (siteId) {
    const candidateSite = await storage.getSite(siteId);
    if (candidateSite && candidateSite.organisationId === user.organisationId) {
      currentSite = candidateSite;
    }
  }
  if (isOrgOwner && user.organisationId) {
    allSites = await storage.getSites(user.organisationId);
  }
  const legalAcceptance = await getCurrentLegalAcceptanceStatus(userId);
  const isPlatformAdmin = await isActivePlatformAdmin(userId);
  const storefrontCurrency = process.env.XPRESSPRO_STOREFRONT_ENABLED === "true" && user.organisationId
    ? await new StorefrontService(db).organisationCurrency(user.organisationId) : null;

  return { ...user, currentSiteId: siteId, userType: isOrgOwner ? "owner" : "staff", role: effectiveRole, accessProfile, planSlug, saas, agencyAccessRevoked, saasSuspended: !!saas && !agencyAccessRevoked && !isOrgOwner && !saas.activeStaffIds.includes(user.id), passwordHash: undefined, currentSite, allSites, legalAcceptance, isPlatformAdmin, storefrontCurrency };
}

async function ensureUserOrganisation(userId: string) {
  const user = await authStorage.getUser(userId);
  if (!user || user.organisationId) return;
  if (user.userType === "staff") return;
  await storage.migrateToMultiSite();
}

function hashResetToken(token: string) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function buildBaseUrl(req: any) {
  const configured = process.env.APP_BASE_URL?.trim();
  const replitDomain = process.env.REPLIT_DOMAINS?.split(",")[0]?.trim();
  const candidate = configured || (replitDomain ? `https://${replitDomain}` : "");
  if (!candidate) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("APP_BASE_URL or REPLIT_DOMAINS must be configured in production");
    }
    return `${req.protocol}://${req.get("host")}`;
  }
  const url = new URL(candidate);
  if (process.env.NODE_ENV === "production" && url.protocol !== "https:") {
    throw new Error("The production password-reset base URL must use HTTPS");
  }
  return url.origin;
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function validatePassword(password: string): string | null {
  if (Buffer.byteLength(password, "utf8") > 72) return "AUTH_PASSWORD_TOO_LONG";
  if (password.length < 10) {
    return "Password must be at least 10 characters";
  }
  const normalized = password.toLowerCase();
  const common = ["password", "123456", "123456789", "qwerty", "xpresspro", "pressing"];
  if (common.some((value) => normalized.includes(value))) {
    return "Password is too common";
  }
  return null;
}

function passwordResetEmailHtml(resetLink: string) {
  const safeResetLink = escapeHtml(resetLink);
  return `
    <div style="font-family:Arial,sans-serif;line-height:1.5;color:#111827">
      <h2 style="margin:0 0 12px">Réinitialisation de votre mot de passe XPRESSPRO</h2>
      <p>Utilisez le bouton ci-dessous pour créer un nouveau mot de passe.</p>
      <p>
        <a href="${safeResetLink}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:600">
          Réinitialiser mon mot de passe
        </a>
      </p>
      <p style="font-size:13px;color:#4b5563">Ce lien expire dans 30 minutes. Si vous n'avez pas demandé cette action, ignorez cet email.</p>
      <p style="font-size:12px;color:#6b7280">Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur:<br>${safeResetLink}</p>
    </div>
  `;
}

async function sendPasswordResetEmail(user: { email: string | null }, resetLink: string): Promise<boolean> {
  if (!user.email) return false;
  const from = process.env.PASSWORD_RESET_EMAIL_FROM || process.env.EMAIL_FROM || "XPRESSPRO <onboarding@resend.dev>";

  if (process.env.RESEND_API_KEY) {
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${process.env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from,
          to: user.email,
          subject: "Réinitialisation de votre mot de passe XPRESSPRO",
          html: passwordResetEmailHtml(resetLink),
        }),
      });
      if (response.ok) return true;
      console.error("Password reset Resend delivery failed:", await response.text());
    } catch (error) {
      console.error("Password reset Resend delivery error:", error);
    }
  }

  try {
    const connectors = new ReplitConnectors();
    const response = await connectors.proxy("resend", "/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: user.email,
        subject: "Réinitialisation de votre mot de passe XPRESSPRO",
        html: passwordResetEmailHtml(resetLink),
      }),
    });
    if (response.ok) return true;

    let providerError = `HTTP ${response.status}`;
    try {
      const errorBody = await response.json() as { name?: string; message?: string };
      providerError = [errorBody.name, errorBody.message].filter(Boolean).join(": ") || providerError;
    } catch {
      // Keep the status-only error so response bodies never expose message content.
    }
    console.error("Password reset Resend connector delivery failed:", providerError);
  } catch (error) {
    console.error("Password reset Resend connector delivery error:", error);
  }

  if (process.env.SENDGRID_API_KEY) {
    try {
      const response = await fetch("https://api.sendgrid.com/v3/mail/send", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${process.env.SENDGRID_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          personalizations: [{ to: [{ email: user.email }] }],
          from: { email: process.env.SENDGRID_FROM_EMAIL || "noreply@xpresspro.app", name: process.env.SENDGRID_FROM_NAME || "XPRESSPRO" },
          subject: "Réinitialisation de votre mot de passe XPRESSPRO",
          content: [{ type: "text/html", value: passwordResetEmailHtml(resetLink) }],
        }),
      });
      if (response.ok) return true;
      console.error("Password reset SendGrid delivery failed:", await response.text());
    } catch (error) {
      console.error("Password reset SendGrid delivery error:", error);
    }
  }

  return false;
}

async function sendPasswordResetLink(user: { phone: string | null; email: string | null }, resetLink: string): Promise<boolean> {
  const emailDelivered = await sendPasswordResetEmail(user, resetLink);
  if (emailDelivered) return true;

  const hasTwilio = !!(
    process.env.TWILIO_ACCOUNT_SID &&
    process.env.TWILIO_AUTH_TOKEN &&
    process.env.TWILIO_WHATSAPP_FROM &&
    user.phone
  );

  if (hasTwilio) {
    try {
      const twilioModule: any = await import("twilio");
      const twilio = twilioModule.default ?? twilioModule;
      const client = twilio(process.env.TWILIO_ACCOUNT_SID!, process.env.TWILIO_AUTH_TOKEN!);
      await client.messages.create({
        from: process.env.TWILIO_WHATSAPP_FROM!,
        to: `whatsapp:${user.phone}`,
        body:
          `Réinitialisation XPRESSPRO\n\n` +
          `Utilisez ce lien pour créer un nouveau mot de passe. Il expire dans 30 minutes:\n${resetLink}\n\n` +
          `Si vous n'avez pas demandé cela, ignorez ce message.`,
      });
      return true;
    } catch (error) {
      console.error("Password reset WhatsApp delivery failed:", error);
    }
  }

  console.info("Password reset link generated without a configured delivery provider:", {
    resetTokenGenerated: true,
    deliveryConfigured: false,
  });
  return false;
}

function readLoginIdentifier(body: { identifier?: unknown; email?: unknown } | undefined) {
  return normalizeLoginIdentifier(body?.identifier ?? body?.email);
}

const authAttemptLimiter = loginRateLimits("auth-attempt", 10, req =>
  readLoginIdentifier(req.body)?.value ?? "invalid-identifier",
);
const loginAccountLimiter = rateLimit({
  name: "auth-attempt:resolved-account",
  windowMs: 15 * 60 * 1000,
  max: 20,
  keyOnly: true,
  key: (_req, res) => res.locals.loginAccount.id,
});

const resolveLoginAccount: RequestHandler = async (req, res, next) => {
  const identifier = readLoginIdentifier(req.body);
  const { password } = req.body ?? {};
  if (!identifier || typeof password !== "string" || !password) {
    res.status(400).json({ message: "AUTH_IDENTIFIER_REQUIRED" });
    return;
  }
  try {
    const user = identifier.kind === "phone"
      ? await authStorage.getUserByLoginPhone(identifier.value)
      : await authStorage.getUserByLoginEmail(identifier.value);
    if (!user?.passwordHash) {
      res.status(401).json({ message: "AUTH_INVALID_CREDENTIALS" });
      return;
    }
    res.locals.loginAccount = user;
    next();
  } catch (error) {
    console.error("Login account lookup error:", error);
    res.status(500).json({ message: "AUTH_UNAVAILABLE" });
  }
};

const passwordResetLimiter = rateLimit({
  name: "password-reset",
  windowMs: 60 * 60 * 1000,
  max: 5,
  key: (req) => String(req.body?.identifier || req.body?.email || "").trim().toLowerCase(),
});

const passwordHashLimiter = rateLimit({
  name: "password-hash",
  windowMs: 15 * 60 * 1000,
  max: 5,
});

const registrationLimiter = rateLimit({
  name: "registration",
  windowMs: 60 * 60 * 1000,
  max: 5,
  key: (req) => String(req.body?.email || "").trim().toLowerCase(),
});

const staffOnboardingLimiter = rateLimit({
  name: "staff-onboarding",
  windowMs: 60 * 60 * 1000,
  max: 10,
  key: (req) => String(req.params?.token || ""),
});

const passwordResetConfirmLimiter = rateLimit({
  name: "password-reset-confirm",
  windowMs: 60 * 60 * 1000,
  max: 10,
  key: (req) => String(req.body?.token || ""),
});

export function registerAuthRoutes(app: Express): void {
  app.post("/api/auth/register", registrationLimiter, passwordHashLimiter, async (req, res) => {
    const acquisitionJourney = registrationJourney(req);
    try {
      const { email, password, firstName, lastName, phone, businessName, acceptedLegal } = req.body;
      if (!email || !password) {
        return res.status(400).json({ message: "Email and password are required" });
      }
      if (acceptedLegal !== true) {
        return res.status(400).json({ message: "You must accept the current Terms, Privacy Policy, and Cookie Policy to create an account." });
      }
      const passwordError = validatePassword(String(password));
      if (passwordError) {
        return res.status(400).json({ message: passwordError });
      }

      const existingUser = await authStorage.getUserByEmail(email);
      if (existingUser) {
        return res.status(409).json({ message: "An account with this email already exists" });
      }

      const passwordHash = await bcrypt.hash(password, 10);
      const user = await createSalesRegistrationUser({
        email,
        passwordHash,
        firstName: firstName || null,
        lastName: lastName || null,
        phone: phone || null,
        businessName: businessName || null,
        userType: "owner",
        role: "owner",
      }, req.body.salesReferralCode);

      await new Promise<void>((resolve, reject) =>
        req.session.regenerate((err) => (err ? reject(err) : resolve()))
      );
      (req.session as any).userId = user.id;

      await ensureUserOrganisation(user.id);
      if (saasAccessEnabled()) {
        const created = await authStorage.getUser(user.id);
        if (created?.organisationId && saasOrganisationAccessEnabled(created.organisationId)) await saasStore.ensure(created.organisationId);
      }

      const userAfterOrg = await authStorage.getUser(user.id);
      await recordCurrentLegalAcceptance({
        userId: user.id,
        organisationId: userAfterOrg?.organisationId ?? null,
        siteId: userAfterOrg?.currentSiteId ?? null,
        source: "registration",
        ipAddress: clientIp(req),
        userAgent: req.get("user-agent") ?? null,
        metadata: {
          documents: CURRENT_LEGAL_DOCUMENTS.documents,
        },
      });

      const response = await buildUserResponse(user.id);

      (req.session as any).currentSiteId = (response as any)?.currentSiteId ?? null;

      await new Promise<void>((resolve, reject) =>
        req.session.save((err) => (err ? reject(err) : resolve()))
      );

      if (req.body.salesReferralCode) await completeSalesRegistration(user.id, userAfterOrg?.organisationId);

      await recordAcquisitionRegistration(acquisitionJourney).catch(() => console.error("Acquisition registration measurement unavailable"));
      res.status(201).json(response);
    } catch (error) {
      if (error instanceof SalesReferralError) return res.status(409).json({ message: "SALES_REFERRAL_UNAVAILABLE" });
      console.error("Registration error:", error);
      res.status(500).json({ message: "Registration failed" });
    }
  });

  app.post("/api/auth/login", ...authAttemptLimiter, resolveLoginAccount, loginAccountLimiter, async (req, res) => {
    try {
      const { password } = req.body;
      const user = res.locals.loginAccount;

      const valid = await bcrypt.compare(password, user.passwordHash);
      if (!valid) {
        return res.status(401).json({ message: "AUTH_INVALID_CREDENTIALS" });
      }
      if (!(await isOrganisationOwnerUser(user))) {
        return res.status(403).json({ message: "AUTH_USE_STAFF_LOGIN" });
      }

      await new Promise<void>((resolve, reject) =>
        req.session.regenerate((err) => (err ? reject(err) : resolve()))
      );
      (req.session as any).userId = user.id;

      await ensureUserOrganisation(user.id);
      if (saasAccessEnabled()) {
        const created = await authStorage.getUser(user.id);
        if (created?.organisationId && saasOrganisationAccessEnabled(created.organisationId)) await saasStore.ensure(created.organisationId);
      }

      const response = await buildUserResponse(user.id);

      (req.session as any).currentSiteId = (response as any)?.currentSiteId ?? null;

      await new Promise<void>((resolve, reject) =>
        req.session.save((err) => (err ? reject(err) : resolve()))
      );

      res.json(response);
    } catch (error) {
      console.error("Login error:", error);
      res.status(500).json({ message: "AUTH_UNAVAILABLE" });
    }
  });

  app.post("/api/staff/login", ...authAttemptLimiter, resolveLoginAccount, loginAccountLimiter, async (req, res) => {
    try {
      const { password } = req.body;
      const user = res.locals.loginAccount;

      const valid = await bcrypt.compare(password, user.passwordHash);
      if (!valid) {
        return res.status(401).json({ message: "AUTH_INVALID_CREDENTIALS" });
      }
      if (await isOrganisationOwnerUser(user)) {
        return res.status(403).json({ message: "AUTH_USE_OWNER_LOGIN" });
      }

      await new Promise<void>((resolve, reject) =>
        req.session.regenerate((err) => (err ? reject(err) : resolve()))
      );
      (req.session as any).userId = user.id;
      const response = await buildUserResponse(user.id);
      (req.session as any).currentSiteId = (response as any)?.currentSiteId ?? null;
      await new Promise<void>((resolve, reject) =>
        req.session.save((err) => (err ? reject(err) : resolve()))
      );
      res.json(response);
    } catch (error) {
      console.error("Staff login error:", error);
      res.status(500).json({ message: "AUTH_UNAVAILABLE" });
    }
  });

  app.post("/api/staff/onboard/:token", staffOnboardingLimiter, passwordHashLimiter, async (req, res) => {
    try {
      const { email, phone, password, firstName, lastName } = req.body;
      const invitationToken = String(req.params.token || "");
      const identifier = String(email || phone || "").trim();
      if (!identifier || !password) {
        return res.status(400).json({ message: "Email or phone number and password are required" });
      }
      const passwordError = validatePassword(String(password));
      if (passwordError) {
        return res.status(400).json({ message: passwordError });
      }

      const invitation = await storage.getInvitationByToken(invitationToken);
      if (!invitation || invitation.status !== "pending" || invitation.expiresAt < new Date()) {
        return res.status(400).json({ message: "Invalid, expired, or already accepted invitation" });
      }
      const credential = matchingInvitationCredential(invitation.identifier, { email, phone });
      if (!credential) {
        return res.status(400).json({ message: "Invalid, expired, or already accepted invitation" });
      }

      if (credential.kind === "email" && await authStorage.getUserByEmail(credential.value)) {
        return res.status(409).json({ message: "An account already exists. Use staff login instead." });
      }

      const passwordHash = await bcrypt.hash(password, 10);
      const user = await storage.createStaffFromInvitation(invitationToken, {
        email: credential.kind === "email" ? credential.value : null,
        phone: credential.kind === "phone" ? credential.value : null,
        passwordHash,
        firstName: firstName || null,
        lastName: lastName || null,
      });
      if (!user) {
        return res.status(400).json({ message: "Invalid, expired, or already accepted invitation" });
      }

      (req.session as any).userId = user.id;
      (req.session as any).currentSiteId = user.currentSiteId ?? null;
      await new Promise<void>((resolve, reject) =>
        req.session.save((err) => (err ? reject(err) : resolve()))
      );

      const response = await buildUserResponse(user.id);
      res.status(201).json(response);
    } catch (error) {
      if (error instanceof Error && ["STAFF_PHONE_IN_USE", "STAFF_EMAIL_IN_USE"].includes(error.message)) {
        return res.status(409).json({ message: "An account already exists. Use staff login instead." });
      }
      console.error("Staff onboarding error:", error);
      res.status(500).json({ message: "Staff onboarding failed" });
    }
  });

  app.post("/api/auth/password-reset/request", passwordResetLimiter, async (req, res) => {
    try {
      const identifier = normalizeLoginEmail(req.body.identifier || req.body.email);
      const requestedAccountType = req.body.accountType === "staff" ? "staff" : "owner";
      const genericResponse = {
        message: "If an account exists, a password reset link has been sent.",
      };

      if (!identifier) {
        return res.status(200).json(genericResponse);
      }

      const user = await authStorage.getUserByLoginEmail(identifier);

      if (user) {
        const isOwner = await isOrganisationOwnerUser(user);
        const accountType = isOwner ? "owner" : "staff";
        if (accountType === requestedAccountType) {
          const token = crypto.randomBytes(32).toString("hex");
          const tokenHash = hashResetToken(token);
          const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
          await authStorage.createPasswordResetToken({ userId: user.id, tokenHash, accountType, expiresAt });
          const resetLink = `${buildBaseUrl(req)}/reset-password/${token}`;
          const delivered = await sendPasswordResetEmail(user, resetLink);
          return res.json({
            ...genericResponse,
            ...(process.env.NODE_ENV !== "production" ? { resetLink, delivery: delivered ? "configured" : "manual" } : {}),
          });
        }
      }

      res.json(genericResponse);
    } catch (error) {
      console.error("Password reset request error:", error);
      res.status(200).json({ message: "If an account exists, a password reset link has been sent." });
    }
  });

  app.post("/api/auth/password-reset/confirm", passwordResetConfirmLimiter, passwordHashLimiter, async (req, res) => {
    try {
      const token = String(req.body.token || "").trim();
      const password = String(req.body.password || "");
      if (!token || !password) {
        return res.status(400).json({ message: "Reset token and new password are required" });
      }
      const passwordError = validatePassword(password);
      if (passwordError) {
        return res.status(400).json({ message: passwordError });
      }

      const resetToken = await authStorage.getValidPasswordResetToken(hashResetToken(token));
      if (!resetToken) {
        return res.status(400).json({ message: "Invalid or expired reset link" });
      }

      const user = await authStorage.getUser(resetToken.userId);
      if (!user) {
        return res.status(400).json({ message: "Invalid or expired reset link" });
      }

      if (!adminResetTokenMatchesEmail(token,user.email) || (token.startsWith("adm1.") && await adminResetTargetExcluded(pool,user))) {
        return res.status(400).json({ message: "Invalid or expired reset link" });
      }
      const isOwner = await isOrganisationOwnerUser(user);
      const accountType = isOwner ? "owner" : "staff";
      if (accountType !== resetToken.accountType) {
        return res.status(400).json({ message: "Invalid or expired reset link" });
      }

      const passwordHash = await bcrypt.hash(password, 10);
      const consumed = await db.transaction(async (tx) => {
        if(token.startsWith("adm1.") && !await adminResetLockedTargetMatches(tx,user,token)) return false;
        const claimedToken = await authStorage.consumeValidPasswordResetToken(hashResetToken(token), tx);
        if (!claimedToken || claimedToken.id !== resetToken.id || claimedToken.userId !== user.id) {
          return false;
        }
        await authStorage.updatePassword(user.id, passwordHash, tx);
        await authStorage.revokeUserSessions(user.id, tx);
        await tx.update(passwordResetTokens).set({usedAt:new Date()}).where(and(eq(passwordResetTokens.userId,user.id),isNull(passwordResetTokens.usedAt)));
        return true;
      });
      if (!consumed) {
        return res.status(400).json({ message: "Invalid or expired reset link" });
      }

      res.json({ message: "Password updated successfully", accountType });
    } catch (error) {
      console.error("Password reset confirm error:", error);
      res.status(500).json({ message: "Password reset failed" });
    }
  });

  app.get("/api/auth/user", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session.userId;
      const response = await buildUserResponse(userId, req.siteId);
      if (!response) {
        return res.status(404).json({ message: "User not found" });
      }
      res.json(response);
    } catch (error) {
      console.error("Error fetching user:", error);
      res.status(500).json({ message: "Failed to fetch user" });
    }
  });

  app.post("/api/auth/logout", (req, res) => {
    req.session.destroy((err) => {
      if (err) {
        return res.status(500).json({ message: "Logout failed" });
      }
      res.clearCookie("connect.sid");
      res.json({ success: true });
    });
  });

  app.get("/api/logout", (_req, res) => {
    res.status(405).setHeader("Allow", "POST").json({ message: "Use POST /api/auth/logout" });
  });
}
