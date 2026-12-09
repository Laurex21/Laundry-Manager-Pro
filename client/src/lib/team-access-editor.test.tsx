import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TeamAccessEditor } from "../components/team-access-editor";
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
}
console.log("All agency modules, localized labels and unchanged legacy selections verified.");
