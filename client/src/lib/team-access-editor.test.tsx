import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { TeamAccessEditor } from "../components/team-access-editor";
import { useAuth } from "../hooks/use-auth";
import MembershipPlansPage from "../pages/membership-plans";
import { readOnlyTeamModules, teamModules } from "@shared/team-access";
import i18n from "./i18n";

Object.assign(globalThis, { React });

for (const [language, storefront, owner] of [
  ["fr", "Boutique WhatsApp", "Réservés au propriétaire"],
  ["en", "WhatsApp Store", "Owner-only"],
  ["pt", "Loja no WhatsApp", "Reservado ao proprietário"],
]) {
  await i18n.changeLanguage(language);
  const markup = renderToStaticMarkup(
    <TeamAccessEditor value={{ role: "custom", accessProfile: { title: "Test", permissions: { orders: "read" } } }} onChange={() => {}} />,
  );
  assert.equal(markup.match(/<select/g)?.length, teamModules.length);
  assert.equal(markup.match(/value="write"/g)?.length, teamModules.length - readOnlyTeamModules.length);
  assert.equal(markup.match(/value="read" selected=""/g)?.length, 1);
  assert.ok(markup.includes(storefront));
  assert.ok(markup.includes(owner));
  assert.equal(markup.match(/data-testid="team-action-/g)?.length,3);
  for (const key of ["requestCancellation","contactCustomer","sendInvoice"])
    assert.ok(markup.includes("team-action-"+key));
}
console.log("All agency modules, localized labels and unchanged legacy selections verified.");

await i18n.changeLanguage("fr");

const editor = renderToStaticMarkup(<TeamAccessEditor value={{ role: "operator" }} onChange={() => {}} />);
assert.match(editor, /gère les abonnements des clients/);

function OperatorMembershipPlans() {
  const { canAccess } = useAuth();
  assert.equal(canAccess("memberships"), true);
  assert.equal(canAccess("subscriptions"), false);
  return <MembershipPlansPage />;
}

const client = new QueryClient();
client.setQueryData(["/api/auth/user"], { id: "operator-test", role: "operator", userType: "staff" });
client.setQueryData(["/api/subscription-plans"], [{
  id: 1, name: "Offre de test", recurringPrice: "10000", billingCycle: "monthly",
  status: "active", subscriberCount: 2, services: [],
}]);
const operatorPage = renderToStaticMarkup(
  <Router ssrPath="/membership-plans">
    <QueryClientProvider client={client}>
      <OperatorMembershipPlans />
    </QueryClientProvider>
  </Router>,
);
assert.match(operatorPage, /Offre de test/);
assert.ok(!operatorPage.includes(i18n.t("new_plan")));
assert.match(operatorPage, /<button[^>]*disabled=""[^>]*>Modifier<\/button>/);
client.clear();
console.log("Operators can browse customer memberships without plan administration.");
