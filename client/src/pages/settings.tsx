import { TeamAccessEditor } from "@/components/team-access-editor";
import { teamAssignment, type TeamAssignment } from "@shared/team-access";
import { STARTER_RECEIPT_NAME } from "@shared/starter-receipt";
import { recordOnboardingAction } from "@/lib/onboarding-events";
import { useState, useRef, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { DEFAULT_SETTINGS, DEFAULT_TERMS_EN, type ReceiptSettings } from "@/lib/receipt-settings";
import { clearWhatsAppDevicePreference, useWhatsAppLauncher } from "@/components/whatsapp-launcher";
import { invitationEmail, invitationPhone, invitationWhatsAppRecipient } from "@shared/team-invitation";
import { isDemoInvitation } from "@/lib/demo-invitations";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  Building2, Receipt, FileText, Users, Save, Plus, Trash2, Copy,
  Link as LinkIcon, Shield, Clock, Upload, X, Globe2, MoreVertical,
  Mail, MessageCircle, QrCode, Download,
  Gift,
} from "lucide-react";
import QRCode from "qrcode";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { format } from "date-fns";
import { enUS, fr, pt } from "date-fns/locale";

function dateLocaleFor(language: string) {
  if (language.startsWith("fr")) return fr;
  if (language.startsWith("pt")) return pt;
  return enUS;
}

// ─── Identity Tab ─────────────────────────────────────────────────────────────

function BusinessIdentityTab({ settings, onSave, saving }: { settings: any; onSave: (d: any) => void; saving: boolean }) {
  const { t } = useTranslation();
  const [form, setForm] = useState({
    businessName: settings.businessName || "",
    companyRegistrationNumber: settings.companyRegistrationNumber || "",
    tagline: settings.tagline || "",
    address: settings.address || "",
    city: settings.city || "",
    country: settings.country || "",
    phone: settings.phone || "",
    phone2: settings.phone2 || "",
    email: settings.email || "",
    website: settings.website || "",
    whatsappAppPreference: settings.whatsappAppPreference || "ask",
    logoBase64: settings.logoBase64 || "",
    receiptQrCodeBase64: settings.receiptQrCodeBase64 || "",
    receiptQrCodeTarget: settings.receiptQrCodeTarget || "",
    receiptQrCodeLabel: settings.receiptQrCodeLabel || "",
  });
  const fileRef = useRef<HTMLInputElement>(null);
  const qrFileRef = useRef<HTMLInputElement>(null);

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 500 * 1024) {
      alert(t("logo_file_size_error"));
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      setForm((f) => ({ ...f, logoBase64: ev.target?.result as string }));
    };
    reader.readAsDataURL(file);
  };

  const generateReceiptQr = async () => {
    const target = form.receiptQrCodeTarget.trim();
    if (!/^https?:\/\//i.test(target)) {
      alert(t("receipt_qr_invalid_link"));
      return;
    }
    const receiptQrCodeBase64 = await QRCode.toDataURL(target, {
      errorCorrectionLevel: "M",
      margin: 2,
      width: 320,
      color: { dark: "#111827", light: "#ffffff" },
    });
    setForm((current) => ({ ...current, receiptQrCodeBase64 }));
  };

  const handleQrUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      alert(t("receipt_qr_invalid_file"));
      return;
    }
    if (file.size > 500 * 1024) {
      alert(t("receipt_qr_file_size_error"));
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      setForm((current) => ({
        ...current,
        receiptQrCodeBase64: ev.target?.result as string,
        receiptQrCodeTarget: "",
      }));
    };
    reader.readAsDataURL(file);
  };

  const F = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <div className="space-y-6 max-w-2xl">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-2 md:col-span-2">
          <Label htmlFor="businessName">{t("business_name_label")}</Label>
          <Input id="businessName" value={form.businessName} onChange={F("businessName")} placeholder={t("business_name_placeholder")} data-testid="input-business-name" />
        </div>
        <div className="space-y-2 md:col-span-2">
          <Label htmlFor="companyRegistrationNumber">{t("company_registration_number")}</Label>
          <Input
            id="companyRegistrationNumber"
            value={form.companyRegistrationNumber}
            onChange={F("companyRegistrationNumber")}
            placeholder={t("company_registration_number_placeholder")}
            data-testid="input-company-registration-number"
          />
        </div>
        <div className="space-y-2 md:col-span-2">
          <Label htmlFor="tagline">{t("tagline")}</Label>
          <Input id="tagline" value={form.tagline} onChange={F("tagline")} placeholder={t("tagline_placeholder")} data-testid="input-tagline" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="phone">{t("phone_primary")}</Label>
          <Input id="phone" value={form.phone} onChange={F("phone")} placeholder="+237 655 000 000" data-testid="input-phone" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="phone2">{t("phone_secondary")}</Label>
          <Input id="phone2" value={form.phone2} onChange={F("phone2")} placeholder="+237 656 000 001" data-testid="input-phone2" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="email">{t("email")}</Label>
          <Input id="email" type="email" value={form.email} onChange={F("email")} placeholder="hello@xpresspro.cm" data-testid="input-email" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="website">{t("website")}</Label>
          <Input id="website" value={form.website} onChange={F("website")} placeholder="https://xpresspro.cm" data-testid="input-website" />
        </div>
        <div className="space-y-2 md:col-span-2">
          <Label htmlFor="address">{t("street_address")}</Label>
          <Input id="address" value={form.address} onChange={F("address")} placeholder={t("street_address_placeholder")} data-testid="input-address" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="city">{t("city")}</Label>
          <Input id="city" value={form.city} onChange={F("city")} placeholder="Douala" data-testid="input-city" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="country">{t("country")}</Label>
          <Input id="country" value={form.country} onChange={F("country")} placeholder={t("country_placeholder")} data-testid="input-country" />
        </div>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-sm">
            <MessageCircle className="h-4 w-4 text-[#128C7E]" aria-hidden="true" />
            {t("whatsapp_messenger")}
          </CardTitle>
          <CardDescription className="text-xs">{t("whatsapp_messenger_description")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="whatsappAppPreference">{t("default_whatsapp_app")}</Label>
            <Select
              value={form.whatsappAppPreference}
              onValueChange={(value) => setForm((current) => ({ ...current, whatsappAppPreference: value }))}
            >
              <SelectTrigger id="whatsappAppPreference" data-testid="select-whatsapp-app-preference">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ask">{t("whatsapp_preference_ask")}</SelectItem>
                <SelectItem value="whatsapp">{t("whatsapp_preference_personal")}</SelectItem>
                <SelectItem value="business">{t("whatsapp_preference_business")}</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-xs leading-relaxed text-muted-foreground">{t("whatsapp_preference_hint")}</p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={clearWhatsAppDevicePreference}
            data-testid="button-reset-whatsapp-device-choice"
          >
            {t("reset_whatsapp_device_choice")}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm">{t("business_logo")}</CardTitle>
          <CardDescription className="text-xs">{t("logo_upload_desc")}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex items-center gap-4">
            {form.logoBase64 ? (
              <div className="relative">
                <img src={form.logoBase64} alt={t("logo_preview_alt")} className="h-16 w-16 object-contain rounded-lg border" />
                <button onClick={() => setForm((f) => ({ ...f, logoBase64: "" }))} className="absolute -top-2 -right-2 bg-destructive text-destructive-foreground rounded-full w-5 h-5 flex items-center justify-center" data-testid="button-remove-logo">
                  <X className="w-3 h-3" />
                </button>
              </div>
            ) : (
              <div className="h-16 w-16 rounded-lg border-2 border-dashed border-muted-foreground/30 flex items-center justify-center">
                <Building2 className="w-6 h-6 text-muted-foreground/50" />
              </div>
            )}
            <div>
              <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleLogoUpload} data-testid="input-logo-file" />
              <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()} data-testid="button-upload-logo">
                <Upload className="w-4 h-4 mr-2" />
                {form.logoBase64 ? t("change_logo") : t("upload_logo")}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-sm">
            <QrCode className="h-4 w-4" aria-hidden="true" />
            {t("receipt_qr_title")}
          </CardTitle>
          <CardDescription className="text-xs">{t("receipt_qr_description")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-start gap-4">
            {form.receiptQrCodeBase64 ? (
              <div className="relative shrink-0">
                <img src={form.receiptQrCodeBase64} alt={t("receipt_qr_preview_alt")} className="h-24 w-24 rounded-lg border bg-white object-contain p-1" />
                <button
                  type="button"
                  onClick={() => setForm((current) => ({ ...current, receiptQrCodeBase64: "", receiptQrCodeTarget: "", receiptQrCodeLabel: "" }))}
                  className="absolute -right-2 -top-2 flex h-5 w-5 items-center justify-center rounded-full bg-destructive text-destructive-foreground"
                  aria-label={t("receipt_qr_remove")}
                  data-testid="button-remove-receipt-qr"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ) : (
              <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-lg border-2 border-dashed border-muted-foreground/30">
                <QrCode className="h-8 w-8 text-muted-foreground/50" />
              </div>
            )}
            <div className="min-w-0 flex-1 space-y-3">
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  value={form.receiptQrCodeTarget}
                  onChange={(event) => setForm((current) => ({
                    ...current,
                    receiptQrCodeTarget: event.target.value,
                    receiptQrCodeBase64: current.receiptQrCodeTarget === event.target.value ? current.receiptQrCodeBase64 : "",
                  }))}
                  placeholder={t("receipt_qr_link_placeholder")}
                  aria-label={t("receipt_qr_link_label")}
                  data-testid="input-receipt-qr-target"
                />
                <Button type="button" variant="outline" onClick={generateReceiptQr} data-testid="button-generate-receipt-qr">
                  <QrCode className="mr-2 h-4 w-4" />
                  {t("receipt_qr_generate")}
                </Button>
              </div>
              <div className="flex items-center gap-2">
                <div className="h-px flex-1 bg-border" />
                <span className="text-[11px] uppercase tracking-wide text-muted-foreground">{t("receipt_qr_or")}</span>
                <div className="h-px flex-1 bg-border" />
              </div>
              <input ref={qrFileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={handleQrUpload} data-testid="input-receipt-qr-file" />
              <Button type="button" variant="outline" size="sm" onClick={() => qrFileRef.current?.click()} data-testid="button-upload-receipt-qr">
                <Upload className="mr-2 h-4 w-4" />
                {t("receipt_qr_upload")}
              </Button>
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="receiptQrCodeLabel">{t("receipt_qr_caption")}</Label>
            <Input
              id="receiptQrCodeLabel"
              value={form.receiptQrCodeLabel}
              onChange={F("receiptQrCodeLabel")}
              placeholder={t("receipt_qr_caption_placeholder")}
              maxLength={160}
              data-testid="input-receipt-qr-label"
            />
          </div>
        </CardContent>
      </Card>

      <Button onClick={() => onSave(form)} disabled={saving} data-testid="button-save-identity">
        <Save className="w-4 h-4 mr-2" />
        {saving ? t("saving") : t("save_changes")}
      </Button>
    </div>
  );
}

// ─── Receipt Layout Tab ───────────────────────────────────────────────────────

function ReceiptLayoutTab({ settings, onSave, saving }: { settings: any; onSave: (d: any) => void; saving: boolean }) {
  const { t } = useTranslation();
  const [form, setForm] = useState({
    receiptHeaderColor: settings.receiptHeaderColor || "#1e3a5f",
    receiptLanguage: settings.receiptLanguage || "en",
    showLogo: settings.showLogo ?? true,
    showPickupDate: settings.showPickupDate ?? true,
    showGarmentList: settings.showGarmentList ?? true,
    showPaymentHistory: settings.showPaymentHistory ?? true,
    showTerms: settings.showTerms ?? true,
    receiptFooterNote: settings.receiptFooterNote || "",
  });

  const LANGUAGE_OPTIONS = [
    { value: "en", label: t("language_english") },
    { value: "fr", label: "Français" },
    { value: "pt", label: "Português" },
    { value: "both", label: t("language_both_en_fr") },
    { value: "all", label: t("language_all_en_fr_pt") },
  ];

  const toggles = [
    { key: "showLogo" as const, labelKey: "show_logo" },
    { key: "showPickupDate" as const, labelKey: "show_pickup_date" },
    { key: "showGarmentList" as const, labelKey: "show_garment_list" },
    { key: "showPaymentHistory" as const, labelKey: "show_payment_history" },
    { key: "showTerms" as const, labelKey: "show_terms" },
  ];

  return (
    <div className="space-y-6 max-w-2xl">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label>{t("header_color")}</Label>
          <div className="flex items-center gap-3">
            <input
              type="color"
              value={form.receiptHeaderColor}
              onChange={(e) => setForm((f) => ({ ...f, receiptHeaderColor: e.target.value }))}
              className="h-10 w-20 cursor-pointer rounded border border-input"
              data-testid="input-header-color"
            />
            <Input
              value={form.receiptHeaderColor}
              onChange={(e) => setForm((f) => ({ ...f, receiptHeaderColor: e.target.value }))}
              className="font-mono text-sm"
              placeholder="#1e3a5f"
              data-testid="input-header-color-text"
            />
          </div>
        </div>
        <div className="space-y-2">
          <Label>{t("receipt_language")}</Label>
          <Select value={form.receiptLanguage} onValueChange={(v) => setForm((f) => ({ ...f, receiptLanguage: v }))}>
            <SelectTrigger data-testid="select-receipt-language">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {LANGUAGE_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2 md:col-span-2">
          <Label>{t("footer_note")}</Label>
          <Input
            value={form.receiptFooterNote}
            onChange={(e) => setForm((f) => ({ ...f, receiptFooterNote: e.target.value }))}
            placeholder="Thank you for your trust · Merci de votre confiance · Obrigado pela confiança"
            data-testid="input-footer-note"
          />
        </div>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm">{t("sections_to_show")}</CardTitle>
          <CardDescription className="text-xs">{t("sections_hint")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {toggles.map(({ key, labelKey }) => (
            <div key={key} className="flex items-center justify-between">
              <Label className="text-sm font-normal">{t(labelKey)}</Label>
              <Switch
                checked={form[key]}
                onCheckedChange={(v) => setForm((f) => ({ ...f, [key]: v }))}
                data-testid={`toggle-${key}`}
              />
            </div>
          ))}
        </CardContent>
      </Card>

      <div className="border rounded-lg overflow-hidden">
        <div className="text-xs p-3 font-bold text-white" style={{ backgroundColor: form.receiptHeaderColor }}>
          <div>
            <div className="text-sm font-bold">{t("business_name")}</div>
            <div className="opacity-80 text-xs">{t("laundry_manager")}</div>
            <div className="mt-2">
              <div className="opacity-70 text-xs">{t("order_id")}</div>
              <div className="text-lg font-black leading-tight">#001</div>
            </div>
          </div>
        </div>
        <div className="p-3 bg-muted/30">
          <p className="text-xs text-muted-foreground">{t("receipt_preview")}</p>
          {form.receiptFooterNote && <p className="text-xs text-center mt-2 italic text-muted-foreground">"{form.receiptFooterNote}"</p>}
        </div>
      </div>

      <Button onClick={() => onSave(form)} disabled={saving} data-testid="button-save-layout">
        <Save className="w-4 h-4 mr-2" />
        {saving ? t("saving") : t("save_changes")}
      </Button>
    </div>
  );
}

// ─── Terms Tab ────────────────────────────────────────────────────────────────

function TermsTab({ settings, onSave, saving }: { settings: any; onSave: (d: any) => void; saving: boolean }) {
  const { t } = useTranslation();
  const [termsOfService, setTermsOfService] = useState(settings.termsOfService || DEFAULT_TERMS_EN);

  return (
    <div className="space-y-4 max-w-2xl">
      <div>
        <Label>{t("terms_of_service_label")}</Label>
        <p className="text-xs text-muted-foreground mt-1 mb-2">{t("terms_one_per_line")}</p>
        <Textarea
          value={termsOfService}
          onChange={(e) => setTermsOfService(e.target.value)}
          rows={12}
          className="font-mono text-sm resize-y"
          placeholder={t("terms_placeholder")}
          data-testid="textarea-terms"
        />
      </div>
      <div className="flex gap-2">
        <Button onClick={() => onSave({ termsOfService })} disabled={saving} data-testid="button-save-terms">
          <Save className="w-4 h-4 mr-2" />
          {saving ? t("saving") : t("save_terms")}
        </Button>
        <Button
          variant="outline"
          onClick={() => setTermsOfService(DEFAULT_TERMS_EN)}
          data-testid="button-reset-terms"
        >
          {t("reset_to_default")}
        </Button>
      </div>
    </div>
  );
}

function LoyaltyTab({ settings }: { settings: any }) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [enabled, setEnabled] = useState(Boolean(settings.loyaltyProgramEnabled));
  const { data: program } = useQuery<any>({ queryKey: ["/api/loyalty-program"] });
  const [form, setForm] = useState({
    pointsPerOrder: 10,
    spendAmountPerPoint: 500,
    renewalBonus: 50,
    referralBonus: 100,
    rewardPointsRequired: 100,
    rewardValue: 500,
    pointExpireDays: "",
    isActive: true,
  });
  useEffect(() => {
    if (!program) return;
    setForm({
      pointsPerOrder: Number(program.pointsPerOrder ?? 10),
      spendAmountPerPoint: Number(program.spendAmountPerPoint ?? 500),
      renewalBonus: Number(program.renewalBonus ?? 50),
      referralBonus: Number(program.referralBonus ?? 100),
      rewardPointsRequired: Number(program.rewardPointsRequired ?? 100),
      rewardValue: Number(program.rewardValue ?? 500),
      pointExpireDays: program.pointExpireDays ?? "",
      isActive: Boolean(program.isActive),
    });
  }, [program]);
  const saveMut = useMutation({
    mutationFn: async () => {
      const programResponse = await fetch("/api/loyalty-program", {
        method: "PUT", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled,
          ...form,
          pointExpireDays: form.pointExpireDays === "" ? null : Number(form.pointExpireDays),
        }),
      });
      if (!programResponse.ok) throw new Error(await programResponse.text());
      return programResponse.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/settings"] });
      qc.invalidateQueries({ queryKey: ["/api/loyalty-program"] });
      toast({ title: t("settings_saved") });
    },
    onError: (error: any) => toast({ title: t("error"), description: error.message, variant: "destructive" }),
  });
  const numberField = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) =>
    setForm(current => ({ ...current, [key]: event.target.value }));
  return (
    <div className="space-y-4 max-w-2xl">
      <div className="flex items-center justify-between gap-4 rounded-lg border p-4">
        <div>
          <Label htmlFor="loyalty-enabled">{t("loyalty_program")}</Label>
          <p className="text-sm text-muted-foreground mt-1">{t("loyalty_program_desc")}</p>
        </div>
        <Switch
          id="loyalty-enabled"
          checked={enabled}
          onCheckedChange={setEnabled}
          data-testid="switch-loyalty-program"
        />
      </div>
      <div className={`grid sm:grid-cols-2 gap-4 ${enabled ? "" : "opacity-50 pointer-events-none"}`}>
        <div className="space-y-2">
          <Label htmlFor="loyalty-points-order">{t("loyalty_points_per_order")}</Label>
          <Input id="loyalty-points-order" type="number" min="0" value={form.pointsPerOrder} onChange={numberField("pointsPerOrder")} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="loyalty-points-spend">{t("loyalty_spend_amount_per_point")}</Label>
          <Input id="loyalty-points-spend" type="number" min="1" step="1" value={form.spendAmountPerPoint} onChange={numberField("spendAmountPerPoint")} inputMode="decimal" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="loyalty-renewal">{t("loyalty_renewal_bonus")}</Label>
          <Input id="loyalty-renewal" type="number" min="0" value={form.renewalBonus} onChange={numberField("renewalBonus")} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="loyalty-referral">{t("loyalty_referral_bonus")}</Label>
          <Input id="loyalty-referral" type="number" min="0" value={form.referralBonus} onChange={numberField("referralBonus")} />
        </div>
        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor="loyalty-expiry">{t("loyalty_expiry_days")}</Label>
          <Input id="loyalty-expiry" type="number" min="1" value={form.pointExpireDays} onChange={numberField("pointExpireDays")} placeholder={t("loyalty_never_expires")} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="loyalty-reward-points">{t("loyalty_reward_points_required")}</Label>
          <Input id="loyalty-reward-points" type="number" min="1" value={form.rewardPointsRequired} onChange={numberField("rewardPointsRequired")} inputMode="numeric" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="loyalty-reward-value">{t("loyalty_reward_value")}</Label>
          <Input id="loyalty-reward-value" type="number" min="1" step="1" value={form.rewardValue} onChange={numberField("rewardValue")} inputMode="decimal" />
        </div>
      </div>
      <Button
        onClick={() => saveMut.mutate()}
        disabled={saveMut.isPending}
        data-testid="button-save-loyalty"
      >
        <Save className="w-4 h-4 mr-2" />
        {saveMut.isPending ? t("saving") : t("save_changes")}
      </Button>
    </div>
  );
}

// ─── Team & Sites Tab ─────────────────────────────────────────────────────────

type TeamInvitation = {
  accessProfile?: TeamAssignment["accessProfile"];
  id: number | string;
  token: string;
  identifier: string;
  notificationPhone?: string | null;
  role: string;
  expiresAt: string;
  siteName: string;
};

function invitationLink(token: string) {
  const path = isDemoInvitation(token) ? "/demo/invitation/" : "/join/";
  return `${window.location.origin}${path}${encodeURIComponent(token)}`;
}

function TeamTab() {
  const { t, i18n } = useTranslation();
  const { openWhatsApp } = useWhatsAppLauncher();
  const { user, isOwner, userRole } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [shareInvite, setShareInvite] = useState<TeamInvitation | null>(null);
  const [messagePreview, setMessagePreview] = useState<{ invitation: TeamInvitation; channel: "email" | "whatsapp" } | null>(null);
  const [newSiteOpen, setNewSiteOpen] = useState(false);
  const [editSite, setEditSite] = useState<any | null>(null);
  const [memberEdit, setMemberEdit] = useState<{ siteId: number; userId: string; name: string; assignment: TeamAssignment } | null>(null);
  const [inviteForm, setInviteForm] = useState<TeamAssignment & { siteId: string; identifier: string; notificationPhone: string }>({ siteId: "", identifier: "", notificationPhone: "", role: "operator" });
  const validInviteEmail = invitationEmail.safeParse(inviteForm.identifier).success;
  const invalidInvitePhone = Boolean(inviteForm.notificationPhone.trim() && !invitationPhone(inviteForm.notificationPhone));
  const [newSiteName, setNewSiteName] = useState("");
  const [newSiteAddress, setNewSiteAddress] = useState("");
  const [newSiteCity, setNewSiteCity] = useState("");
  const [copiedLink, setCopiedLink] = useState<string | null>(null);

  const { data: sites = [] } = useQuery<any[]>({
    queryKey: ["/api/sites"],
  });

  const { data: pending = [] } = useQuery<TeamInvitation[]>({
    queryKey: ["/api/invitations/pending"],
    enabled: isOwner,
  });

  const { data: membersMap } = useQuery({
    queryKey: ["/api/sites", sites.map((s: any) => s.id)],
    queryFn: async () => {
      const map: Record<number, any[]> = {};
      await Promise.all(sites.map(async (s: any) => {
        const res = await fetch(`/api/sites/${s.id}/members`, { credentials: "include" });
        if (res.ok) map[s.id] = await res.json();
      }));
      return map;
    },
    enabled: sites.length > 0,
  });

  const createSiteMut = useMutation({
    mutationFn: async (data: any) => {
      const res = await fetch("/api/sites", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error(await res.text());
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/sites"] });
      setNewSiteOpen(false);
      setNewSiteName("");
      setNewSiteAddress("");
      setNewSiteCity("");
      toast({ title: t("site_created") });
    },
    onError: (e: any) => toast({ title: t("error"), description: e.message, variant: "destructive" }),
  });

  const deleteSiteMut = useMutation({
    mutationFn: async (id: number) => {
      const res = await fetch(`/api/sites/${id}`, { method: "DELETE", credentials: "include" });
      if (!res.ok) throw new Error(await res.text());
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/sites"] });
      toast({ title: t("site_removed") });
    },
    onError: (e: any) => toast({ title: t("error"), description: e.message, variant: "destructive" }),
  });

  const updateSiteMut = useMutation({
    mutationFn: async ({ id, data }: { id: number; data: any }) => {
      const payload = {
        name: data.name,
        address: data.address || "",
        city: data.city || "",
        phone: data.phone || "",
      };
      const res = await fetch(`/api/sites/${id}`, {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const error = await res.json().catch(async () => ({ message: await res.text() }));
        throw new Error(error.message || t("failed_update_site"));
      }
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/sites"] });
      setEditSite(null);
      toast({ title: t("site_updated") });
    },
    onError: (e: any) => toast({ title: t("error"), description: e.message, variant: "destructive" }),
  });

  const removeMemberMut = useMutation({
    mutationFn: async ({ siteId, userId }: { siteId: number; userId: string }) => {
      const res = await fetch(`/api/sites/${siteId}/members/${userId}`, { method: "DELETE", credentials: "include" });
      if (!res.ok) throw new Error(await res.text());
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/sites"] });
      toast({ title: t("member_removed") });
    },
  });

  const changeRoleMut = useMutation({
    mutationFn: async ({ siteId, userId, assignment }: { siteId: number; userId: string; assignment: TeamAssignment }) => {
      const res = await fetch(`/api/sites/${siteId}/members/${userId}/role`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(assignment),
      });
      if (!res.ok) throw new Error(await res.text());
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/sites"] });
      setMemberEdit(null);
      toast({ title: t("role_updated") });
    },
    onError: (e: Error) => toast({ title: t("error"), description: e.message, variant: "destructive" }),
  });

  const inviteMut = useMutation({
    mutationFn: async (data: typeof inviteForm) => {
      const res = await fetch("/api/invitations", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error(await res.text());
      const invitation = await res.json() as Omit<TeamInvitation, "siteName"> & { siteId: number };
      if (!invitation.token) throw new Error(t("invite_link_unavailable"));
      return invitation;
    },
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: ["/api/invitations/pending"] });
      setInviteOpen(false);
      setInviteForm({ siteId: "", identifier: "", notificationPhone: "", role: "operator" });
      setShareInvite({ ...data, siteName: sites.find(site => site.id === data.siteId)?.name ?? "" });
      void navigator.clipboard?.writeText(invitationLink(data.token)).catch(() => {});
    },
    onError: (e: any) => toast({ title: t("error"), description: e.message, variant: "destructive" }),
  });

  const revokeInviteMut = useMutation({
    mutationFn: async (id: TeamInvitation["id"]) => {
      const res = await fetch(`/api/invitations/${id}`, { method: "DELETE", credentials: "include" });
      if (!res.ok) throw new Error(await res.text());
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/invitations/pending"] });
      toast({ title: t("invitation_revoked") });
    },
  });

  async function copyInviteLink(invitation: TeamInvitation) {
    try {
      await navigator.clipboard.writeText(invitationLink(invitation.token));
      setCopiedLink(invitation.token);
      setTimeout(() => setCopiedLink(null), 2000);
    } catch {
      setShareInvite(invitation);
      toast({ title: t("invite_copy_manually") });
    }
  }

  function invitationMessage(invitation: TeamInvitation) {
    return t("team_invite_message", { site: invitation.siteName || "XpressPro", link: invitationLink(invitation.token) });
  }

  function emailInviteLink(invitation: TeamInvitation) {
    if (isDemoInvitation(invitation.token)) return invitationLink(invitation.token);
    const address = encodeURIComponent(invitation.identifier).replace("%40", "@");
    return `mailto:${address}?subject=${encodeURIComponent(t("team_invite_subject"))}&body=${encodeURIComponent(invitationMessage(invitation))}`;
  }

  function previewDemoEmail(event: React.MouseEvent, invitation: TeamInvitation) {
    if (!isDemoInvitation(invitation.token)) return;
    event.preventDefault();
    setShareInvite(null);
    setMessagePreview({ invitation, channel: "email" });
  }

  function notifyInvite(invitation: TeamInvitation) {
    if (!(Date.parse(invitation.expiresAt) > Date.now())) {
      toast({ title: t("invitation_not_found_or_expired"), variant: "destructive" });
      return;
    }
    const phone = invitationWhatsAppRecipient(invitation);
    if (!phone) return;
    setShareInvite(null);
    if (isDemoInvitation(invitation.token)) {
      setMessagePreview({ invitation, channel: "whatsapp" });
      return;
    }
    openWhatsApp({ phone, text: invitationMessage(invitation) });
  }

  const ROLE_COLORS: Record<string, string> = {
    owner: "bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300",
    manager: "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300",
    operator: "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300",
  };

  if (!isOwner) {
    return (
      <div className="max-w-xl">
        <Card>
          <CardContent className="p-8 text-center">
            <Shield className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
            <p className="text-sm text-muted-foreground">{t("team_owner_only")}</p>
            <Badge className={`mt-3 ${ROLE_COLORS[userRole]}`}>{userRole}</Badge>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-3xl">
      {/* Sites */}
      <div className="flex items-center justify-between">
        <h3 className="text-base font-semibold">{t("sites")}</h3>
        <Button size="sm" onClick={() => setNewSiteOpen(true)} data-testid="button-add-site">
          <Plus className="w-4 h-4 mr-2" />
          {t("add_site")}
        </Button>
      </div>

      <div className="space-y-4">
        {sites.map((site: any) => {
          const members: any[] = membersMap?.[site.id] || [];
          return (
            <Card key={site.id} data-testid={`card-site-${site.id}`}>
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle className="text-sm">{site.name}</CardTitle>
                    {(site.city || site.address) && (
                      <CardDescription className="text-xs">{[site.address, site.city].filter(Boolean).join(", ")}</CardDescription>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className="text-xs">{t("members_count", { count: site.memberCount || members.length })}</Badge>
                    {isOwner && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="h-7 w-7" data-testid={`button-site-menu-${site.id}`}>
                            <MoreVertical className="w-4 h-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => setEditSite(site)}>{t("edit_site")}</DropdownMenuItem>
                          <DropdownMenuItem
                            className="text-destructive"
                            onClick={() => {
                              if (confirm(t("remove_site_confirm", { name: site.name }))) deleteSiteMut.mutate(site.id);
                            }}
                          >
                            {t("delete_site")}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </div>
                </div>
              </CardHeader>
              {members.length > 0 && (
                <CardContent className="pt-0">
                  <div className="space-y-2">
                    {members.map((m: any) => (
                      <div key={m.userId} className="flex items-center justify-between py-1.5" data-testid={`row-member-${m.userId}`}>
                        <div className="flex items-center gap-3">
                          <Avatar className="w-7 h-7">
                            <AvatarFallback className="text-xs">{(m.name || m.userId)?.[0]?.toUpperCase()}</AvatarFallback>
                          </Avatar>
                          <div>
                            <p className="text-sm font-medium">{m.name || m.userId}</p>
                            {m.email && <p className="text-xs text-muted-foreground">{m.email}</p>}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <Button variant="outline" size="sm" disabled={m.role === "owner"} data-testid={`select-role-${m.userId}`}
                            onClick={() => setMemberEdit({ siteId: site.id, userId: m.userId, name: m.name, assignment: { role: m.role, accessProfile: m.accessProfile } })}>
                            {m.accessProfile?.title || t("role_" + m.role)}
                          </Button>
                          {m.role !== "owner" && (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-destructive hover:bg-destructive/10"
                              onClick={() => removeMemberMut.mutate({ siteId: site.id, userId: m.userId })}
                              data-testid={`button-remove-member-${m.userId}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                  <Button size="sm" variant="outline" className="mt-3 w-full" onClick={() => { setInviteForm((f) => ({ ...f, siteId: String(site.id) })); setInviteOpen(true); }} data-testid={`button-invite-to-${site.id}`}>
                    <Plus className="w-4 h-4 mr-2" />
                    {t("invite_member")}
                  </Button>
                </CardContent>
              )}
              {members.length === 0 && (
                <CardContent className="pt-0">
                  <Button size="sm" variant="outline" className="w-full" onClick={() => { setInviteForm((f) => ({ ...f, siteId: String(site.id) })); setInviteOpen(true); }} data-testid={`button-invite-first-${site.id}`}>
                    <Plus className="w-4 h-4 mr-2" />
                    {t("invite_first_member")}
                  </Button>
                </CardContent>
              )}
            </Card>
          );
        })}
        {sites.length === 0 && (
          <div className="text-center py-12 border border-dashed rounded-lg">
            <Globe2 className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
            <p className="text-sm text-muted-foreground">{t("no_sites_create_first")}</p>
          </div>
        )}
      </div>

      {/* Pending Invitations */}
      {pending.length > 0 && (
        <div>
          <h3 className="text-base font-semibold mb-3">{t("pending_invitations")}</h3>
          <div className="space-y-2">
            {pending.map(inv => (
              <div key={inv.id} className="flex flex-col gap-3 p-3 rounded-lg bg-muted/40 border sm:flex-row sm:items-center sm:justify-between" data-testid={`row-invite-${inv.id}`}>
                <div className="flex min-w-0 items-center gap-3">
                  <div className="bg-yellow-100 dark:bg-yellow-900/30 p-2 rounded-full">
                    <Clock className="w-3.5 h-3.5 text-yellow-600 dark:text-yellow-400" />
                  </div>
                  <div className="min-w-0">
                    <p className="break-words text-sm font-medium">{inv.identifier}</p>
                    <p className="text-xs text-muted-foreground">{inv.siteName} · {inv.accessProfile?.title || t("role_" + inv.role, inv.role)} · {t("expires")} {format(new Date(inv.expiresAt), "MMM dd", { locale: dateLocaleFor(i18n.language) })}</p>
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  {invitationEmail.safeParse(inv.identifier).success && Date.parse(inv.expiresAt) > Date.now() && <Button asChild variant="ghost" size="icon">
                    <a href={emailInviteLink(inv)} onClick={event => previewDemoEmail(event, inv)} aria-label={t("invite_share_email")} title={t("invite_share_email")}>
                      <Mail className="h-4 w-4" />
                    </a>
                  </Button>}
                  {invitationWhatsAppRecipient(inv) && <Button
                    variant="outline"
                    size="sm"
                    onClick={() => notifyInvite(inv)}
                    disabled={!(Date.parse(inv.expiresAt) > Date.now())}
                    data-testid={`button-whatsapp-invite-${inv.id}`}
                  >
                    <MessageCircle className="mr-2 h-4 w-4" />{t("invite_notify_whatsapp")}
                  </Button>}
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    onClick={() => copyInviteLink(inv)}
                    data-testid={`button-copy-invite-${inv.id}`}
                    title={t("copy_invite_link")}
                  >
                    {copiedLink === inv.token ? <span className="text-xs text-green-600">✓</span> : <Copy className="w-3.5 h-3.5" />}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 text-destructive"
                    onClick={() => revokeInviteMut.mutate(inv.id)}
                    data-testid={`button-revoke-invite-${inv.id}`}
                  >
                    <X className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Dialogs */}
      {messagePreview && (
        <Dialog open onOpenChange={open => { if (!open) setMessagePreview(null); }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t(messagePreview.channel === "email" ? "demo_team_email_preview" : "demo_team_whatsapp_preview")}</DialogTitle>
              <DialogDescription>{t("demo_team_invite_notice")}</DialogDescription>
            </DialogHeader>
            <p className="break-words text-sm font-medium">{messagePreview.channel === "email" ? messagePreview.invitation.identifier : "+" + invitationWhatsAppRecipient(messagePreview.invitation)}</p>
            <p className="whitespace-pre-line break-words text-sm">{invitationMessage(messagePreview.invitation)}</p>
            <Button asChild><a href={invitationLink(messagePreview.invitation.token)}>{t("demo_team_open")}</a></Button>
          </DialogContent>
        </Dialog>
      )}
      {shareInvite && (
        <Dialog open onOpenChange={open => { if (!open) setShareInvite(null); }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t(isDemoInvitation(shareInvite.token) ? "demo_team_invite_title" : "invitation_created")}</DialogTitle>
              <DialogDescription>{t("share_invitation_link", { identifier: shareInvite.identifier })}</DialogDescription>
            </DialogHeader>
            <Input aria-label={t("copy_invite_link")} readOnly value={invitationLink(shareInvite.token)} onFocus={e => e.target.select()} />
            <DialogFooter className="flex-wrap gap-2">
              <Button variant="outline" onClick={() => copyInviteLink(shareInvite)}>
                <Copy className="mr-2 h-4 w-4" />{copiedLink === shareInvite.token ? t("invite_link_copied") : t("copy_invite_link")}
              </Button>
              {invitationEmail.safeParse(shareInvite.identifier).success && Date.parse(shareInvite.expiresAt) > Date.now() && <Button asChild variant="outline">
                <a href={emailInviteLink(shareInvite)} onClick={event => previewDemoEmail(event, shareInvite)}><Mail className="mr-2 h-4 w-4" />{t("invite_share_email")}</a>
              </Button>}
              {invitationWhatsAppRecipient(shareInvite) && <Button onClick={() => notifyInvite(shareInvite)} data-testid="button-whatsapp-created-invite">
                <MessageCircle className="mr-2 h-4 w-4" />{t("invite_notify_whatsapp")}
              </Button>}
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      <Dialog open={!!memberEdit} onOpenChange={open => { if (!open) setMemberEdit(null); }}>
        {memberEdit && <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader><DialogTitle>{memberEdit.name}</DialogTitle></DialogHeader>
          <TeamAccessEditor value={memberEdit.assignment} onChange={assignment => setMemberEdit({ ...memberEdit, assignment })}/>
          <DialogFooter><Button disabled={changeRoleMut.isPending || !teamAssignment.safeParse(memberEdit.assignment).success}
            onClick={() => changeRoleMut.mutate(memberEdit)}>{t("save")}</Button></DialogFooter>
        </DialogContent>}
      </Dialog>
      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t("invite_team_member")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>{t("sites")}</Label>
              <Select value={inviteForm.siteId} onValueChange={(v) => setInviteForm((f) => ({ ...f, siteId: v }))}>
                <SelectTrigger data-testid="select-invite-site">
                  <SelectValue placeholder={t("sites")} />
                </SelectTrigger>
                <SelectContent>
                  {sites.map((s: any) => (
                    <SelectItem key={s.id} value={String(s.id)}>{s.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="invite-identifier">{t("email")}</Label>
              <Input
                id="invite-identifier"
                type="email"
                autoComplete="off"
                required
                aria-invalid={Boolean(inviteForm.identifier && !validInviteEmail)}
                value={inviteForm.identifier}
                onChange={(e) => setInviteForm((f) => ({ ...f, identifier: e.target.value }))}
                placeholder={t("invite_email_placeholder")}
                data-testid="input-invite-identifier"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="invite-phone">{t("invite_whatsapp_phone")}</Label>
              <Input
                id="invite-phone"
                type="tel"
                autoComplete="off"
                aria-describedby="invite-phone-hint"
                aria-invalid={invalidInvitePhone}
                value={inviteForm.notificationPhone}
                onChange={(e) => setInviteForm((f) => ({ ...f, notificationPhone: e.target.value }))}
                placeholder={t("phone_placeholder")}
                data-testid="input-invite-notification-phone"
              />
              <p id="invite-phone-hint" className="text-xs text-muted-foreground">{t(invalidInvitePhone ? "invite_invalid_phone" : "invite_phone_hint")}</p>
            </div>
            <TeamAccessEditor value={inviteForm} onChange={assignment => setInviteForm(f => ({ ...f, ...assignment }))}/>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setInviteOpen(false)}>{t("cancel")}</Button>
            <Button onClick={() => inviteMut.mutate(inviteForm)} disabled={inviteMut.isPending || !inviteForm.siteId || !validInviteEmail || invalidInvitePhone || !teamAssignment.safeParse(inviteForm).success} data-testid="button-send-invite">
              <LinkIcon className="w-4 h-4 mr-2" />
              {inviteMut.isPending ? t("sending") : t("create_invite_link")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={newSiteOpen} onOpenChange={setNewSiteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("add_new_site")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>{t("site_name_label")}</Label>
              <Input value={newSiteName} onChange={(e) => setNewSiteName(e.target.value)} placeholder={t("site_name_placeholder")} data-testid="input-site-name" />
            </div>
            <div className="space-y-2">
              <Label>{t("address")}</Label>
              <Input value={newSiteAddress} onChange={(e) => setNewSiteAddress(e.target.value)} placeholder={t("street_address_placeholder")} data-testid="input-site-address" />
            </div>
            <div className="space-y-2">
              <Label>{t("city")}</Label>
              <Input value={newSiteCity} onChange={(e) => setNewSiteCity(e.target.value)} placeholder="Yaounde" data-testid="input-site-city" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewSiteOpen(false)}>{t("cancel")}</Button>
            <Button onClick={() => createSiteMut.mutate({ name: newSiteName, address: newSiteAddress, city: newSiteCity })} disabled={createSiteMut.isPending || !newSiteName} data-testid="button-create-site">
              {createSiteMut.isPending ? t("creating") : t("create_site")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!editSite} onOpenChange={() => setEditSite(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("edit_site")}</DialogTitle>
          </DialogHeader>
          {editSite && (
            <div className="space-y-4 py-2">
              <div className="space-y-2">
                <Label>{t("sites")}</Label>
                <Input value={editSite.name} onChange={(e) => setEditSite((s: any) => ({ ...s, name: e.target.value }))} data-testid="input-edit-site-name" />
              </div>
              <div className="space-y-2">
                <Label>{t("address")}</Label>
                <Input value={editSite.address || ""} onChange={(e) => setEditSite((s: any) => ({ ...s, address: e.target.value }))} data-testid="input-edit-site-address" />
              </div>
              <div className="space-y-2">
                <Label>{t("city")}</Label>
                <Input value={editSite.city || ""} onChange={(e) => setEditSite((s: any) => ({ ...s, city: e.target.value }))} data-testid="input-edit-site-city" />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditSite(null)}>{t("cancel")}</Button>
            <Button onClick={() => updateSiteMut.mutate({ id: editSite.id, data: editSite })} disabled={updateSiteMut.isPending} data-testid="button-save-site-edit">
              {updateSiteMut.isPending ? t("saving") : t("save_changes")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ─── Main Settings Page ───────────────────────────────────────────────────────

export default function Settings() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const qc = useQueryClient();
  const { isOwner, planSlug } = useAuth();

  const { data: settings, isLoading } = useQuery<any>({
    queryKey: ["/api/settings", planSlug],
  });

  const saveMut = useMutation({
    mutationFn: async (data: any) => {
      const res = await fetch("/api/settings", {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error(await res.text());
      return res.json();
    },
    onSuccess: (_data, variables) => {
      if ("businessName" in variables) recordOnboardingAction("identity");
      qc.invalidateQueries({ queryKey: ["/api/settings"] });
      toast({ title: t("settings_saved") });
    },
    onError: (e: any) => toast({ title: t("error"), description: e.message, variant: "destructive" }),
  });

  const merged = { ...DEFAULT_SETTINGS, ...(settings || {}) };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-48 bg-muted animate-pulse rounded" />
        <div className="h-96 bg-muted animate-pulse rounded" />
      </div>
    );
  }

  if (!isOwner) {
    return (
      <div className="flex items-center justify-center min-h-64">
        <Card className="max-w-sm w-full">
          <CardContent className="p-8 text-center">
            <Shield className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
            <h2 className="font-semibold mb-2">{t("access_denied")}</h2>
            <p className="text-sm text-muted-foreground">{t("settings_owner_only")}</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6 page-fade-in" data-testid="settings-page-redesign">
      <div className="rounded-2xl border border-primary/10 bg-card p-5 shadow-sm">
        <h1 className="text-2xl font-display font-bold text-[#082D5B] sm:text-3xl">{t("settings")}</h1>
        <p className="text-muted-foreground mt-1">{t("settings_subtitle")}</p>
      </div>

      <Card className="rounded-2xl border-[#082D5B]/15 bg-card shadow-sm" data-testid="settings-install-xpresspro">
        <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#082D5B] text-white"><Download className="h-5 w-5" aria-hidden="true" /></div>
            <div><h2 className="font-semibold text-[#082D5B]">{t("install_xpresspro", "Installer XpressPro")}</h2><p className="mt-1 text-sm text-muted-foreground">{t("install_xpresspro_settings_desc", "Accédez à l’application depuis l’écran d’accueil de votre téléphone ou le bureau de votre ordinateur.")}</p></div>
          </div>
          <Button type="button" variant="outline" className="shrink-0" onClick={() => window.dispatchEvent(new Event("xpresspro:open-install-help"))} data-testid="button-settings-install-help">{t("install_xpresspro_guide", "Voir le guide")}</Button>
        </CardContent>
      </Card>

      {planSlug === "starter" ? (
        <Card data-testid="starter-settings-basic">
          <CardHeader>
            <CardTitle>{t("business_name")}</CardTitle>
            <CardDescription>{t("starter_receipt_name_description")}</CardDescription>
          </CardHeader>
          <CardContent><p className="font-semibold">{STARTER_RECEIPT_NAME}</p></CardContent>
        </Card>
      ) : <Tabs defaultValue="identity">
        <TabsList className="flex h-auto w-full max-w-full gap-1 overflow-x-auto rounded-xl border border-primary/10 bg-card p-1.5 shadow-sm sm:grid sm:max-w-2xl sm:grid-cols-5" data-testid="settings-tabs">
          <TabsTrigger value="identity" className="min-w-[3rem] shrink-0 gap-2 sm:min-w-0" data-testid="tab-identity">
            <Building2 className="w-4 h-4" />
            <span className="hidden sm:inline">{t("business")}</span>
          </TabsTrigger>
          <TabsTrigger value="receipt" className="min-w-[3rem] shrink-0 gap-2 sm:min-w-0" data-testid="tab-receipt">
            <Receipt className="w-4 h-4" />
            <span className="hidden sm:inline">{t("receipt")}</span>
          </TabsTrigger>
          <TabsTrigger value="terms" className="min-w-[3rem] shrink-0 gap-2 sm:min-w-0" data-testid="tab-terms">
            <FileText className="w-4 h-4" />
            <span className="hidden sm:inline">{t("terms")}</span>
          </TabsTrigger>
          <TabsTrigger value="team" className="min-w-[3rem] shrink-0 gap-2 sm:min-w-0" data-testid="tab-team">
            <Users className="w-4 h-4" />
            <span className="hidden sm:inline">{t("team")}</span>
          </TabsTrigger>
          <TabsTrigger value="loyalty" className="min-w-[3rem] shrink-0 gap-2 sm:min-w-0" data-testid="tab-loyalty">
            <Gift className="w-4 h-4" />
            <span className="hidden sm:inline">{t("loyalty")}</span>
          </TabsTrigger>
        </TabsList>

        <div className="mt-6">
          <TabsContent value="identity">
            <Card className="rounded-2xl border-primary/10 shadow-sm">
              <CardHeader>
                <CardTitle>{t("business_identity")}</CardTitle>
                <CardDescription>{t("business_identity_desc")}</CardDescription>
              </CardHeader>
              <CardContent>
                <BusinessIdentityTab settings={merged} onSave={(d) => saveMut.mutate(d)} saving={saveMut.isPending} />
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="receipt">
            <Card className="rounded-2xl border-primary/10 shadow-sm">
              <CardHeader>
                <CardTitle>{t("receipt_layout")}</CardTitle>
                <CardDescription>{t("receipt_layout_desc")}</CardDescription>
              </CardHeader>
              <CardContent>
                <ReceiptLayoutTab settings={merged} onSave={(d) => saveMut.mutate(d)} saving={saveMut.isPending} />
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="terms">
            <Card className="rounded-2xl border-primary/10 shadow-sm">
              <CardHeader>
                <CardTitle>{t("terms_conditions")}</CardTitle>
                <CardDescription>{t("terms_conditions_desc")}</CardDescription>
              </CardHeader>
              <CardContent>
                <TermsTab settings={merged} onSave={(d) => saveMut.mutate(d)} saving={saveMut.isPending} />
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="team">
            <Card className="rounded-2xl border-primary/10 shadow-sm">
              <CardHeader>
                <CardTitle>{t("team_sites")}</CardTitle>
                <CardDescription>{t("team_sites_desc")}</CardDescription>
              </CardHeader>
              <CardContent>
                <TeamTab />
              </CardContent>
            </Card>
          </TabsContent>
          <TabsContent value="loyalty">
            <Card className="rounded-2xl border-primary/10 shadow-sm">
              <CardHeader>
                <CardTitle>{t("loyalty_program")}</CardTitle>
                <CardDescription>{t("loyalty_program_desc")}</CardDescription>
              </CardHeader>
              <CardContent>
                <LoyaltyTab settings={merged} />
              </CardContent>
            </Card>
          </TabsContent>
        </div>
      </Tabs>}
    </div>
  );
}
