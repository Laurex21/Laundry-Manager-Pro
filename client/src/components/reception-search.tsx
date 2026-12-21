import { OrderIdentity } from "@/components/order-identity";
import { useQuery } from "@tanstack/react-query";
import { Camera, ScanLine, Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { receptionMatches, type DirectoryEntry, type OrderEntry } from "@/lib/reception";
import { StatusBadge } from "./status-badge";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";

type Reader = new () => { detect: (video: HTMLVideoElement) => Promise<{ rawValue: string }[]> };

function Scanner({ onRead }: { onRead: (value: string) => void }) {
  const { t } = useTranslation();
  const video = useRef<HTMLVideoElement>(null);
  const [manual, setManual] = useState(false);
  useEffect(() => {
    const Detector = (window as Window & { BarcodeDetector?: Reader }).BarcodeDetector;
    if (!Detector || !navigator.mediaDevices?.getUserMedia) {
      setManual(true);
      return;
    }
    let closed = false;
    let stream: MediaStream | undefined;
    let timer: number;
    const stop = () => stream?.getTracks().forEach(track => track.stop());
    const fail = () => { stop(); if (!closed) setManual(true); };
    async function start(Detector: Reader) {
      const detector = new Detector();
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } } });
      if (closed || !video.current) return stop();
      video.current.srcObject = stream;
      await video.current.play();
      async function read() {
        if (closed || !video.current) return;
        const [code] = await detector.detect(video.current);
        if (closed) return;
        // A scan is always a search, never a URL to open or an action to execute.
        if (code?.rawValue) return onRead(code.rawValue.trim().slice(0, 80));
        timer = window.setTimeout(() => read().catch(fail), 250);
      }
      await read();
    }
    void start(Detector).catch(fail);
    return () => { closed = true; clearTimeout(timer); stop(); };
  }, [onRead]);
  return manual ? <p>{t("desk_manual")}</p> : <video ref={video} muted playsInline className="max-h-[55vh] w-full rounded-xl" />;
}

export function ReceptionSearch() {
  const { user, currentSite, canAccess } = useAuth();
  const { t } = useTranslation();
  const [, navigate] = useLocation();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [scan, setScan] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const open = !!query.trim();
  const contacts = canAccess("customers");
  const scope = [user?.id, currentSite.id, user?.accessProfile];
  // Load the existing branch directory only when a search is started.
  const orders = useQuery<OrderEntry[]>({ queryKey: ["/api/orders", "reception", ...scope], enabled: open, staleTime: 15000 });
  const customers = useQuery<(DirectoryEntry & {siteId: number})[]>({
    queryKey: ["/api/customers", "reception", ...scope], enabled: open && contacts, staleTime: 15000,
  });
  const results = open ? receptionMatches(query,
    orders.data?.filter(o => o.siteId === currentSite.id) ?? [],
    contacts ? customers.data?.filter(c => c.siteId === currentSite.id) ?? [] : [], contacts,
  ) : { orders: [], customers: [] };
  const count = results.orders.length + results.customers.length;
  const limit = expanded ? 50 : 5;
  const busy = orders.isLoading || (contacts && customers.isLoading);
  const failed = orders.isError || (contacts && customers.isError);
  const label = t(contacts ? "desk_search" : "desk_search_private");
  function clear() { setQuery(""); setExpanded(false); input.current?.focus(); }
  return <div onKeyDown={e => { if (e.key === "Escape") clear(); }}>
    <div className="flex min-h-12 items-center gap-2 rounded-2xl border bg-card pl-3 shadow-sm focus-within:ring-2 focus-within:ring-primary sm:min-h-14 sm:pl-5">
      <Search className="size-5 shrink-0 text-muted-foreground" />
      <input ref={input} value={query} type="text" autoComplete="off" inputMode="search" maxLength={80}
        onChange={e => { setQuery(e.target.value); setExpanded(false); }}
        onKeyDown={e => {
          if (e.key !== "Enter" || busy || failed || count !== 1) return;
          navigate(results.orders[0] ? "/orders/" + results.orders[0].id : "/customers/" + results.customers[0].id);
        }}
        aria-label={label} placeholder={label}
        className="min-w-0 flex-1 bg-transparent py-3 text-base outline-none placeholder:text-[13px] placeholder:text-muted-foreground md:placeholder:text-base" />
      {open && <button className="grid size-11 place-items-center" aria-label={t("desk_clear")} onClick={clear}><X className="size-4" /></button>}
      <button className="grid size-12 place-items-center text-primary" onClick={() => setScan(true)} aria-label={t("desk_scan")}>
        <ScanLine className="size-5" />
      </button>
    </div>
    {open && <div className="mt-2 max-h-72 divide-y overflow-auto rounded-2xl border bg-card text-sm shadow-sm" data-testid="reception-results">
      <div role="status" className="px-4 py-2 text-muted-foreground">
        {busy ? t("loading") : failed ? t("financial_refresh_failed") : t("desk_results", { count })}
        {failed && <button className="ml-2 font-bold text-primary" onClick={() => { void orders.refetch(); if (contacts) void customers.refetch(); }}>{t("retry")}</button>}
      </div>
      {results.orders.slice(0,limit).map(o => <Link key={o.id} href={"/orders/"+o.id} className="flex items-center justify-between gap-2 px-4 py-3 hover:bg-muted">
        <span className="min-w-0 break-words"><b>{o.customer?.name}</b><br /><OrderIdentity order={o} /></span><StatusBadge status={o.status} />
      </Link>)}
      {results.customers.slice(0,limit).map(c => <Link key={c.id} href={"/customers/"+c.id} className="block break-words px-4 py-3 hover:bg-muted">
        <b>{c.name}</b> · {c.phone}
      </Link>)}
      {Math.max(results.orders.length,results.customers.length)>limit &&
        (expanded ? <p className="p-3">{t("desk_refine")}</p> : <button className="p-3 font-semibold text-primary" onClick={() => setExpanded(true)}>{t("desk_more")}</button>)}
    </div>}
    <Dialog open={scan} onOpenChange={setScan}>
      <DialogContent onCloseAutoFocus={e => {e.preventDefault(); input.current?.focus();}}>
        <DialogTitle className="flex items-center gap-2"><Camera className="size-5" />{t("desk_scan")}</DialogTitle>
        {scan && <Scanner onRead={value => {setScan(false); setExpanded(false); setQuery(value);}} />}
      </DialogContent>
    </Dialog>
  </div>;
}
