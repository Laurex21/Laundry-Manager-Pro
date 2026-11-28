import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";

const url = "/api/platform-admin/consulting-launch-projects";
type Brief = { checkout_id: string; email: string; project_city: string; project_budget: number; project_stage: string };
export function LaunchProjectAdmin() {
  const queue = useQuery<Brief[]>({queryKey:[url], queryFn: async () => (await apiRequest("GET",url)).json(),refetchOnMount:"always"});
  const upload = useMutation({
    mutationFn: async ({id, file}: {id: string; file: File}) => {
      if (!file.size || file.size > 8*1024*1024) throw Error("Choisissez un PDF de 8 Mo maximum.");
      const response = await fetch(url + "/" + id + "/document",{method:"PUT",headers:{"Content-Type":"application/pdf"},body:file});
      if (!response.ok) throw Error("Vérifiez le PDF et actualisez la liste avant de réessayer.");
    },
    onSuccess: () => queue.refetch(),
  });
  return <section className="space-y-4"><h2 className="text-xl font-bold">Plans de lancement à préparer</h2>
    <Button variant="outline" onClick={() => queue.refetch()}>Actualiser</Button>
    {queue.isError && <p role="alert">Chargement impossible.</p>}
    {queue.data?.length === 0 && <p>Aucun projet en attente.</p>}
    {queue.data?.map(project => <form key={project.checkout_id} className="space-y-3 rounded border bg-white p-4" onSubmit={e=>{
      e.preventDefault(); const file = new FormData(e.currentTarget).get("pdf");
      if (file instanceof File) upload.mutate({id:project.checkout_id,file});
    }}>
      <h3 className="font-semibold">{project.email} · {project.project_city}</h3>
      <p>Budget envisagé · {project.project_budget.toLocaleString("fr-FR")} FCFA</p><p>{project.project_stage}</p>
      <label className="block">Plan personnalisé (PDF, 8 Mo maximum)<input type="file" className="block" accept="application/pdf" name="pdf" required/></label>
      <Button disabled={upload.isPending}>Mettre ce PDF à disposition du client</Button>
    </form>)}
    {upload.isError && <p role="alert">{upload.error.message}</p>}
    {upload.isSuccess && <p role="status">Le client peut télécharger son plan.</p>}
  </section>;
}
