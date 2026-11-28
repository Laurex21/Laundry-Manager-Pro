import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/queryClient";

const url = "/api/consulting-pilot/launch/project";
type Project = { submitted_at: string | null; delivered_at: string | null; project_city: string | null };

export function LaunchProject({userId}: {userId: string}) {
  const project = useQuery<Project>({
    queryKey: [url,userId], queryFn: async () => (await apiRequest("GET",url)).json(),
    refetchOnMount: "always", refetchOnWindowFocus: "always",
    refetchInterval: q => q.state.data?.submitted_at && !q.state.data.delivered_at ? 30000 : false,
  });
  const submit = useMutation({
    mutationFn: async (form: FormData) => apiRequest("POST",url,{city: form.get("city"), budget: Number(form.get("budget")),stage: form.get("stage")}),
    onSettled: () => project.refetch(),
  });
  if (project.isError) return <button onClick={() => project.refetch()}>Recharger mon projet</button>;
  if (!project.data) return <p>Chargement du projet…</p>;
  if (project.data.delivered_at) return <Button asChild><a href={url + "/document"} download>Télécharger mon plan (PDF)</a></Button>;
  if (project.data.submitted_at) return <p role="status">Votre projet à {project.data.project_city} a bien été transmis. Votre conseiller prépare votre plan. Vous pourrez le télécharger ici.</p>;
  return <form className="grid gap-4" onSubmit={e => {e.preventDefault(); submit.mutate(new FormData(e.currentTarget));}}>
    <h3 className="font-bold">Décrivez votre projet</h3>
    <label>Ville du projet<input className="mt-1 block w-full rounded border p-2" name="city" required maxLength={120}/></label>
    <label>Budget envisagé (FCFA)<input className="mt-1 block w-full rounded border p-2" type="number" name="budget" min="0" max="2147483647" required/></label>
    <label>Où en êtes-vous dans votre projet ?<textarea className="mt-1 block w-full rounded border p-2" name="stage" required maxLength={2000}/></label>
    {submit.isError && <p role="alert">Votre projet n’a pas pu être transmis. Vérifiez les informations et réessayez.</p>}
    <Button disabled={submit.isPending}>Transmettre mon projet</Button>
  </form>;
}
