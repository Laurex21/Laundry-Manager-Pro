import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Calculator, ChevronDown } from "lucide-react";
import { serviceKey, type MarginReport } from "@shared/production-margins";
import { apiRequest } from "@/lib/queryClient";
import { ApiResponseError } from "@/lib/access-feedback";
import { useInventoryLabels } from "./inventory-model";

type RateChange = { serviceId: number; unit: string; revision: number; manual: number | null };
type Draft = Record<string, { value: string; revision: number }>;

export function MarginRates({ report }: { report: MarginReport }) {
  const { l, lang, number, currency: currencySymbol } = useInventoryLabels();
  const currency = currencySymbol.trim();
  const { rates, canEdit, month, site } = report;
  const [draft, setDraft] = useState<Draft>({});
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: async (changes: RateChange[]) => {
      await apiRequest("POST", "/api/reports/production-margins/estimates", { month, site, changes });
    },
    onSuccess: async () => {
      setDraft({});
      await client.invalidateQueries({
        predicate: ({ queryKey: [path] }) =>
          typeof path === "string" && path.startsWith("/api/reports/production-margins"),
      });
    },
  });
  const message = l(
    "Utilisez un coût positif avec deux décimales au maximum.",
    "Enter a positive cost with up to two decimal places.",
    "Insira um custo positivo com até duas casas decimais.",
  );
  const changes: RateChange[] = [];
  let invalid = false;
  for (const r of rates) {
    const edit = draft[serviceKey(r)];
    if (!edit) continue;
    const value = edit.value.trim().replace(",", ".");
    const manual = value ? Number(value) : null;
    if (value && (!/^\d{1,9}([.]\d{1,2})?$/.test(value) || !manual || manual > 999999999)) invalid = true;
    if (manual !== r.manual) changes.push({ serviceId: r.serviceId, unit: r.unit, revision: edit.revision, manual });
  }
  const edit = (key: string, value: string, revision: number) => {
    save.reset();
    setDraft((prev) => ({ ...prev, [key]: { value, revision: prev[key]?.revision ?? revision } }));
  };
  const period = new Intl.DateTimeFormat(lang, { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(month + "-01T00:00Z"),
  );
  const unset = rates.filter((r) => !(r.manual ?? r.average)).length;
  return (
    <details className="pm-rates">
      <summary>
        <Calculator />
        <span>
          {l("Estimer les coûts sans cycle", "Estimate costs without cycles", "Estimar custos sem ciclo")}
          <small>
            {period} ·{" "}
            {unset > 0
              ? l(`${unset} à renseigner`, `${unset} missing`, `${unset} em falta`)
              : l("Coûts renseignés", "Costs available", "Custos disponíveis")}
          </small>
        </span>
        <ChevronDown />
      </summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (canEdit && changes.length && !invalid && !save.isPending) save.mutate(changes);
        }}
      >
        <p>
          {l(
            "Ces coûts concernent tous les clients de l’agence pour le mois affiché. La moyenne par kg ou par pièce utilise les commandes avec un seul service et des cycles validés, pondérées par quantité.",
            "Cost per kg or piece applies to orders without cycles at this branch this month. The average is quantity-weighted using approved single-service orders only.",
            "O custo por kg ou peça aplica-se aos pedidos sem ciclo nesta agência e mês. A média é ponderada pela quantidade dos pedidos de serviço único com ciclos validados.",
          )}
        </p>
        <p>
          {canEdit
            ? l(
                "Le coût saisi remplace la moyenne pour les commandes sans cycle. Effacez-le pour revenir au calcul automatique. Les stocks et la caisse restent inchangés.",
                "Enter production cost excluding transport. Clear a value to restore the average if available. No inventory or cash movements.",
                "Insira o custo sem transporte. Apague o valor para voltar à média, se disponível. Sem movimentos de estoque ou caixa.",
              )
            : l(
                "Le propriétaire peut modifier ces coûts.",
                "The owner can edit these costs.",
                "O proprietário pode alterar os custos.",
              )}
        </p>
        {rates.map((r) => {
          const key = serviceKey(r);
          const unit = r.unit === "kg" ? "kg" : l("pièce", "piece", "peça");
          const value = draft[key]?.value ?? String(r.manual ?? "");
          return (
            <label key={key}>
              <span>
                <b>{r.name}</b>
                <small>
                  {r.count}{" "}
                  {l(
                    r.count === 1 ? "commande" : "commandes",
                    r.count === 1 ? "order" : "orders",
                    r.count === 1 ? "pedido" : "pedidos",
                  )}{" "}
                  ·{" "}
                  {r.average
                    ? l("Moyenne", "Average", "Média") +
                      " " +
                      number(r.average) +
                      " " +
                      currency +
                      "/" +
                      unit +
                      " (" +
                      r.samples +
                      ")"
                    : l("Sans moyenne", "No average", "Sem média")}
                </small>
              </span>
              <span className="pm-rate-field">
                {canEdit ? (
                  <input
                    id={"pm-rate-" + key}
                    aria-label={r.name + " · " + currency + "/" + unit}
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    maxLength={12}
                    value={value}
                    disabled={save.isPending}
                    placeholder={r.average ? number(r.average) : "—"}
                    onChange={(e) => edit(key, e.target.value, r.revision)}
                  />
                ) : (
                  <b>{r.manual != null ? number(r.manual) : r.average ? number(r.average) : "—"}</b>
                )}
                <span>
                  {currency}/{unit}
                </span>
              </span>
            </label>
          );
        })}
        {invalid && <p role="alert">{message}</p>}
        {save.isError && (
          <p role="alert">
            {save.error instanceof ApiResponseError && save.error.status === 409
              ? l(
                  "Coûts modifiés entre-temps. Annulez la saisie et actualisez.",
                  "Costs changed. Discard edits and refresh.",
                  "Custos alterados. Cancele e atualize.",
                )
              : l(
                  "Enregistrement impossible. Vérifiez les valeurs et actualisez.",
                  "Unable to save. Check values and refresh.",
                  "Erro ao salvar. Confira os valores e atualize.",
                )}
          </p>
        )}
        {save.isSuccess && (
          <p role="status">
            {l("Coûts enregistrés pour", "Costs saved for", "Custos salvos para")} {period}.
          </p>
        )}
        {canEdit && (
          <footer>
            <button
              type="button"
              disabled={save.isPending}
              onClick={() => {
                setDraft({});
                save.reset();
              }}
            >
              {l("Annuler la saisie", "Discard edits", "Cancelar edição")}
            </button>
            <button type="submit" disabled={!changes.length || invalid || save.isPending}>
              {l("Enregistrer les coûts", "Save costs", "Salvar custos")}
            </button>
          </footer>
        )}
      </form>
    </details>
  );
}
