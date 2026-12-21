// Older snapshots use three different headers. Only replace the matching order
// label in the exported copy. Never substitute current prices, dates or branding.
export function presentArchivedOrder(saved: string, current: string): string {
  if (saved === current || !current.includes('class="order-id-inline"')) return saved;
  const parser = new DOMParser();
  const header = parser.parseFromString(current, "text/html").querySelector(".order-id-inline");
  const primary = header?.querySelector(".id")?.textContent?.trim();
  if (!header || !primary) return saved;
  const short = primary.match(/^(?:N°|No\.|N\.º) ([1-9]\d*)$/)?.[1];
  if (!short) return saved;
  const code = header.querySelector(".order-reference")?.textContent?.trim() || short;
  const doc = parser.parseFromString(saved, "text/html");
  const standard = doc.querySelector(".receipt .header .order-id-inline");
  const thermal = doc.querySelector("main.ticket .line");
  const member = Array.from(doc.querySelectorAll("main header > div"))
    .find(el => el.textContent?.startsWith(`Reçu #${code} · `));
  if (standard?.querySelector(".id")?.textContent === "#" + code) {
    standard.replaceWith(header);
  } else if (thermal?.lastElementChild?.textContent === "#" + code) {
    thermal.replaceWith(header);
  } else if (member) {
    member.before(header);
    member.textContent = member.textContent!.slice(`Reçu #${code} · `.length);
  } else {
    return saved;
  }
  // Earlier standard and thermal receipts also repeated the order code in the address.
  for (const line of doc.querySelectorAll(".receipt .header .brand > p, main.ticket .center .muted")) {
    const parts = (line.textContent ?? "").split(" • ");
    const rest = parts.filter(part => !["N° Reçu #", "Receipt No. #"].some(label => part === label + code));
    if (rest.length !== parts.length) {
      if (rest.length) line.textContent = rest.join(" • ");
      else line.remove();
    }
  }
  return "<!doctype html>" + doc.documentElement.outerHTML;
}
