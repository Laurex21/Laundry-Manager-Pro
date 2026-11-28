export function trainingDestination(search: string) {
  const offer = new URLSearchParams(search).get("formation");
  if (offer === "cours") return "/mes-formations";
  if (offer === "lancement") return "/formation/plan-de-lancement";
  if (offer === "consultation") return "/formation/consultation";
  if (offer === "accompagnement") return "/formation/accompagnement";
  return "/";
}
