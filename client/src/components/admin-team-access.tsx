import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { teamAssignment, type TeamAssignment } from "@shared/team-access";
import { invitationPhone, newTeamInvitation } from "@shared/team-invitation";
import { TeamAccessEditor } from "./team-access-editor";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";

type Entry = TeamAssignment & { id: number; siteId: number; identifier?: string; firstName?: string; lastName?: string; email?: string; phone?: string };
type Directory = { sites: { id: number; name: string }[]; members: Entry[]; pending: Entry[] };
type Edit = { siteId: number; id?: number; name: string; kind: "members" | "invitations"; assignment: TeamAssignment; identifier: string; notificationPhone: string };
type Share = { link: string; email: string; phone: string | null; site: string };

export function AdminTeamAccess({ organisationId }: { organisationId: number }) {
  const { t, i18n } = useTranslation();
  const fr = i18n.language.startsWith("fr");
  const base = "/api/platform-admin/organisations/" + organisationId + "/team-access";
  const [edit, setEdit] = useState<Edit | null>(null);
  const [share, setShare] = useState<Share | null>(null);
  const directory = useQuery<Directory>({ queryKey: [base], queryFn: async () => {
    const res = await fetch(base, { credentials: "include" });
    if (!res.ok) throw new Error(t("error"));
    return res.json();
  } });
  const save = useMutation({ mutationFn: async (draft: Edit) => {
    const path = base + "/sites/" + draft.siteId + "/" + draft.kind + (draft.id ? "/" + draft.id : "");
    const res = await fetch(path, { method: draft.id ? "PATCH" : "POST", credentials: "include", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...draft.assignment, identifier: draft.identifier, notificationPhone: draft.notificationPhone }) });
    if (!res.ok) throw new Error(fr ? "Enregistrement impossible. Vérifiez la boutique, la formule et votre session." : "Could not save. Check the site, plan and session.");
    if (!draft.id) {
      const { invitationLink } = await res.json();
      setShare({ link: invitationLink, email: draft.identifier, phone: invitationPhone(draft.notificationPhone), site: draft.name });
    }
  }, onSuccess: () => { setEdit(null); void directory.refetch(); } });
  function open(draft: Edit) { save.reset(); setShare(null); setEdit(draft); }
  const message = share ? t("team_invite_message", { site: share.site, link: share.link }) : "";
  return <section className="my-5 space-y-4 rounded-xl border bg-card p-4">
    <h3 className="font-semibold">{fr ? "Accès de l’équipe par boutique" : "Team access by location"}</h3>
    {directory.isLoading && <p>{t("loading")}</p>}
    {directory.isError && <Button onClick={() => directory.refetch()}>{t("retry")}</Button>}
    {directory.data?.sites.length === 0 && <p>{fr ? "Aucune boutique active." : "No active locations."}</p>}
    {directory.data?.sites.map(site => <div key={site.id} className="space-y-2 border-t pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-medium">{site.name}</h4>
        <Button size="sm" variant="outline" onClick={() => open({ siteId: site.id, kind: "invitations", name: site.name, identifier: "", notificationPhone: "", assignment: { role: "operator" } })}>{t("invite_team_member")}</Button></div>
      {(["members", "pending"] as const).map(group => directory.data[group].filter(row => row.siteId === site.id).map(row => {
        const name = [row.firstName, row.lastName].filter(Boolean).join(" ") || row.identifier || row.email || row.phone || String(row.id);
        return <div className="flex items-center justify-between gap-2 text-sm" key={group + row.id}>
          <span className="min-w-0 break-words">{name}<small className="block text-muted-foreground">{row.accessProfile?.title || t("role_" + row.role)} · {group === "pending" ? t("pending") : t("active")}</small></span>
          <Button size="sm" variant="outline" onClick={() => open({ id: row.id, siteId: site.id, name, kind: group === "pending" ? "invitations" : "members",
            assignment: { role: row.role, accessProfile: row.accessProfile }, identifier: "", notificationPhone: "" })}>{t("edit")}</Button></div>;
      }))}
    </div>)}
    {share && <div className="space-y-2 rounded-lg bg-muted p-3"><label className="text-sm">{t("invite_team_member")} · {share.email}<Input readOnly value={share.link} onFocus={e => e.target.select()}/></label>
      <div className="flex gap-3 text-sm text-primary underline"><a href={'mailto:' + encodeURIComponent(share.email) + '?subject=' + encodeURIComponent(t("team_invite_subject")) + '&body=' + encodeURIComponent(message)}>{t("email")}</a>
        {share.phone && <a href={'https://wa.me/' + share.phone + '?text=' + encodeURIComponent(message)} target="_blank" rel="noreferrer">WhatsApp</a>}</div></div>}
    <Dialog open={!!edit} onOpenChange={open => { if (!open && !save.isPending) setEdit(null); }}>
      {edit && <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>{edit.name}</DialogTitle></DialogHeader>
        {!edit.id && <><label>{t("email")}<Input required type="email" value={edit.identifier} onChange={e => setEdit({ ...edit, identifier: e.target.value })}/></label>
          <label>{t("invite_whatsapp_phone")}<Input type="tel" value={edit.notificationPhone} onChange={e => setEdit({ ...edit, notificationPhone: e.target.value })}/></label></>}
        <TeamAccessEditor value={edit.assignment} onChange={assignment => setEdit({ ...edit, assignment })}/>
        {save.isError && <p role="alert">{save.error.message}</p>}
        <Button disabled={save.isPending || !(edit.id ? teamAssignment.safeParse(edit.assignment) : newTeamInvitation.safeParse({ ...edit, ...edit.assignment })).success}
          onClick={() => save.mutate(edit)}>{edit.id ? t("save") : t("create_invite_link")}</Button>
      </DialogContent>}
    </Dialog>
  </section>;
}
