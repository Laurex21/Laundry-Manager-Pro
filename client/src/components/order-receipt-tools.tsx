import { clientTimeZoneHeaders } from "@/lib/queryClient";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Printer, Eye } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { depositDocument, thermalDocument, reserveReceiptPrintWindow, renderReceiptInPrintWindow } from "@/lib/receipt";
import { requestReceipt, withReceiptTimeout } from "@/lib/receipt-request";
import { orderDisplayId } from "@/lib/order-display";
import { safeReceiptDocument } from "@/lib/receipt-safety";
import { archiveReceiptHtml, type ReceiptArchiveContext } from "@/lib/receipt-archive";
import { recordOnboardingAction } from "@/lib/onboarding-events";
import { downloadReceiptDocument, normalizeReceiptPresentation, renderReceiptCanvas, saveReceiptBlob, type ReceiptFormat } from "@/lib/receipt-export";
import { ReceiptDownloadMenu } from "./receipt-download-menu";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";

type Props = {order:any;symbol:string;settings:Parameters<typeof depositDocument>[2]};
type Width = 58|80|undefined;
async function documentFor({order,symbol,settings}:Props,width:Width){
  if(order.intake?.member || order.subscriptionCoverage) {
    return requestReceipt(`/api/orders/${order.id}/subscriber-receipt?format=${width?"thermal"+width:"a4"}`, async r=>{
      if(!r.ok)throw new Error("Receipt unavailable");
      return r.text();
    }, {headers:clientTimeZoneHeaders()});
  }
  return width?thermalDocument(order,symbol,settings,width):depositDocument(order,symbol,settings);
}
export async function exportOrderReceipt(props:Props,format:ReceiptFormat,width?:Width){
  const {order}=props;
  const html=await documentFor(props,width);
  const kind=order.intake?.member||order.subscriptionCoverage?"subscriber":"deposit";
  const doc = new DOMParser().parseFromString(html,"text/html");
  doc.querySelectorAll(".toolbar, .no-print, button, script").forEach(node=>node.remove());
  const source = "<!doctype html>"+doc.documentElement.outerHTML;
  const name = `${kind}-receipt-order-${orderDisplayId(order)}${width?"-"+width+"mm":""}`;
  const context: ReceiptArchiveContext & {width?: Width} = {orderId:order.id, kind, width};
  if (!width || format !== "pdf") return downloadReceiptDocument(source, name+".html", format, context);

  // Reuse the canonical snapshot and renderer, with paper dimensions in millimetres.
  const archived = await archiveReceiptHtml(source, context);
  const canvas = await renderReceiptCanvas(safeReceiptDocument(normalizeReceiptPresentation(archived)));
  try {
    const { jsPDF } = await withReceiptTimeout(() => import("jspdf"));
    const height = width * canvas.height / canvas.width;
    const pdf = new jsPDF({ unit: "mm", format: [width, height], orientation: height >= width ? "portrait" : "landscape", compress: true });
    pdf.addImage(canvas, "PNG", 0, 0, width, height, undefined, "FAST");
    saveReceiptBlob(pdf.output("blob"), name + ".pdf");
    recordOnboardingAction("receipt");
  } finally {
    canvas.width = canvas.height = 0;
  }
}
export function OrderReceiptTools(props:Props){
  const {t}=useTranslation();
  const {toast}=useToast();
  const [width,setWidth]=useState<Width>();
  const [preview,setPreview]=useState("");
  const [busy,setBusy]=useState(false);
  async function show(print=false){
    const win=print?reserveReceiptPrintWindow():null;
    try{
      if(print&&!win)throw new Error();
      setBusy(true);
      const doc=new DOMParser().parseFromString(await documentFor(props,width),"text/html");
      doc.querySelectorAll(".toolbar, .no-print, button, script").forEach(node=>node.remove());
      const html=safeReceiptDocument(doc.documentElement.outerHTML);
      if(win){
        renderReceiptInPrintWindow(win,html);
        await Promise.all(Array.from(win.document.images).map(img=>img.decode().catch(()=>undefined)));
        win.print();
      }else setPreview(html);
    }catch{
      win?.close();
      toast({title:t("receipt_failed"),variant:"destructive"});
    }finally{setBusy(false)}
  }
  return <div className="col-span-full space-y-2 rounded-xl border bg-card p-3">
    <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
      {([undefined,80,58] as const).map(w=><button type="button" key={w??"standard"} disabled={busy}
        aria-pressed={w===width} onClick={()=>setWidth(w)} className="rounded-md px-2 py-2 text-xs font-semibold aria-pressed:bg-background aria-pressed:text-primary aria-pressed:shadow-sm">{w?w+" mm":t("receipt_standard")}</button>)}
    </div>
    <div className="flex flex-wrap justify-center gap-1">
      <Button variant="outline" size="icon" disabled={busy} aria-label={t("receipt_preview")} onClick={()=>show()}><Eye size={16}/></Button>
      <ReceiptDownloadMenu size="sm" disabled={busy} onDownload={format=>exportOrderReceipt(props,format,width)}>{t("receipt_short")}</ReceiptDownloadMenu>
      <Button size="sm" variant="outline" disabled={busy} onClick={()=>show(true)}><Printer size={15}/>{t("print_order")}</Button>
    </div>
    <Dialog open={!!preview} onOpenChange={open=>{if(!open)setPreview("")}}>
      <DialogContent className="max-w-[96vw] rounded-xl p-3 sm:max-w-[850px]">
        <DialogHeader><DialogTitle>{t("receipt_preview")}</DialogTitle></DialogHeader>
        <div className="overflow-auto rounded-md bg-muted"><iframe title={t("receipt_preview")} sandbox="" srcDoc={preview}
          className="mx-auto block h-[75dvh] border-0 bg-white" style={{width:width?width+"mm":"100%",minWidth:width?0:680}}/></div>
      </DialogContent>
    </Dialog>
  </div>
}
