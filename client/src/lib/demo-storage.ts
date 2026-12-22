export const keyPrefix = "xpresspro-demo-invitation:";

export function clearDemoInvitations() {
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith(keyPrefix)) localStorage.removeItem(key);
  }
}
