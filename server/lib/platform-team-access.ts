import type { Express, RequestHandler } from "express";
import { and, eq, gt, ne } from "drizzle-orm";
import { organisations, sites, siteInvitations, siteMembers, users } from "@shared/schema";
import { teamAssignment } from "@shared/team-access";
import { newTeamInvitation } from "@shared/team-invitation";
import { hasSaasFeature } from "@shared/saas-plans";
import { db } from "../db";
import { storage } from "../storage";
import { recordSecurityAudit } from "./security-audit";
import { saasForOrganisation } from "./saas-runtime";

export function registerPlatformTeamAccess(app: Express, admin: RequestHandler) {
  const base = "/api/platform-admin/organisations/:org/team-access";
  app.get(base, admin, async (req, res) => {
    const org = Number(req.params.org);
    if (!Number.isSafeInteger(org) || org <= 0) return res.sendStatus(400);
    const [organisation] = await db.select().from(organisations).where(eq(organisations.id, org));
    if (!organisation) return res.sendStatus(404);
    const scope = and(eq(sites.organisationId, org), eq(sites.isActive, true));
    const [locations, members, pending] = await Promise.all([
      db.select({ id: sites.id, name: sites.name }).from(sites).where(scope).orderBy(sites.name),
      db.select({ id: siteMembers.id, siteId: sites.id, role: siteMembers.role, accessProfile: siteMembers.accessProfile,
        email: users.email, phone: users.phone, firstName: users.firstName, lastName: users.lastName }).from(siteMembers)
        .innerJoin(sites, eq(siteMembers.siteId, sites.id)).innerJoin(users, eq(siteMembers.userId, users.id))
        .where(and(scope, eq(users.organisationId, org), ne(users.id, organisation.ownerId), ne(siteMembers.role, "owner"))),
      db.select({ id: siteInvitations.id, siteId: sites.id, identifier: siteInvitations.identifier,
        role: siteInvitations.role, accessProfile: siteInvitations.accessProfile }).from(siteInvitations)
        .innerJoin(sites, eq(siteInvitations.siteId, sites.id)).where(and(scope, eq(siteInvitations.organisationId, org),
          eq(siteInvitations.status, "pending"), gt(siteInvitations.expiresAt, new Date()))),
    ]);
    res.set("Cache-Control", "no-store").json({ sites: locations, members, pending });
  });

  app.post(base + "/sites/:site/invitations", admin, async (req, res) => {
    const org = Number(req.params.org);
    const parsed = newTeamInvitation.safeParse({ ...req.body, siteId: req.params.site });
    if (!Number.isSafeInteger(org) || !parsed.success) return res.sendStatus(400);
    const input = parsed.data;
    const [scope] = await db.select({ owner: organisations.ownerId }).from(sites)
      .innerJoin(organisations, eq(sites.organisationId, organisations.id))
      .where(and(eq(sites.id, input.siteId), eq(sites.organisationId, org), eq(sites.isActive, true)));
    if (!scope) return res.sendStatus(404);
    const state = await saasForOrganisation(org, scope.owner);
    if (state && (!hasSaasFeature(state.plan, "team") || !state.activeSiteIds.includes(input.siteId))) return res.sendStatus(403);
    const invitation = await db.transaction(async tx => {
      const created = await storage.createInvitation({ ...input, organisationId: org, invitedBy: scope.owner }, tx);
      await recordSecurityAudit({ req, organisationId: org, siteId: input.siteId, action: "platform.team_invitation_created",
        targetType: "site_invitation", targetId: created.id, afterState: { role: input.role, accessProfile: input.accessProfile } }, tx);
      return created;
    });
    const origin = process.env.APP_BASE_URL || "https://app.xpressclean.cm";
    res.status(201).json({ invitationLink: new URL("/join/" + invitation.token, origin).href });
  });

  app.patch(base + "/sites/:site/:kind/:id", admin, async (req, res) => {
    const org = Number(req.params.org), site = Number(req.params.site), id = Number(req.params.id);
    const parsed = teamAssignment.safeParse(req.body);
    const kind = req.params.kind;
    if (![org, site, id].every(n => Number.isSafeInteger(n) && n > 0) || (kind !== "members" && kind !== "invitations") || !parsed.success) return res.sendStatus(400);
    const changes = { role: parsed.data.role, accessProfile: parsed.data.accessProfile ?? null };
    const saved = await db.transaction(async tx => {
      const [scope] = await tx.select({ owner: organisations.ownerId }).from(sites)
        .innerJoin(organisations, eq(sites.organisationId, organisations.id))
        .where(and(eq(sites.id, site), eq(sites.organisationId, org), eq(sites.isActive, true))).for("share");
      if (!scope) return false;
      const target = kind === "members" ? "site_member" : "site_invitation";
      if (kind === "members") {
        const [member] = await tx.select({ user: siteMembers.userId }).from(siteMembers).innerJoin(users, eq(siteMembers.userId, users.id))
          .where(and(eq(siteMembers.id, id), eq(siteMembers.siteId, site), ne(siteMembers.role, "owner"),
            eq(users.organisationId, org), ne(users.id, scope.owner))).for("update");
        if (!member) return false;
        await tx.update(siteMembers).set(changes).where(eq(siteMembers.id, id));
      } else {
        const rows = await tx.update(siteInvitations).set(changes).where(and(eq(siteInvitations.id, id),
          eq(siteInvitations.organisationId, org), eq(siteInvitations.siteId, site), eq(siteInvitations.status, "pending"),
          gt(siteInvitations.expiresAt, new Date()))).returning({ id: siteInvitations.id });
        if (!rows.length) return false;
      }
      await recordSecurityAudit({ req, organisationId: org, siteId: site, action: "platform.team_access_updated",
        targetType: target, targetId: id, afterState: changes }, tx);
      return true;
    });
    res.sendStatus(saved ? 204 : 404);
  });
}
