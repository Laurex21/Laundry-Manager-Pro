export function consultingErrorMessage(error: unknown): string {
  const fallback = "Le service est momentanément indisponible. Réessayez.";
  if (!(error instanceof Error)) return fallback;
  const status = (error as Error & {status?:number}).status;
  if (status === 401) return "Votre session a expiré. Reconnectez-vous avant de réessayer.";
  if (status === 403) return "Vous n’avez pas accès à cette action.";
  try {
    const body = JSON.parse(error.message.slice(error.message.indexOf("{")));
    if (typeof body.message === "string" && body.message.length <= 300) return body.message;
  } catch { /* Never show raw HTTP or database errors in the purchase flow. */ }
  return fallback;
}
