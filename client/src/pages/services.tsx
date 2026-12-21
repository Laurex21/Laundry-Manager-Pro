import { useQuery, useQueryClient } from "@tanstack/react-query";
import { hasSaasFeature } from "@shared/saas-plans";
import { lazy } from "react";
import { Layers } from "lucide-react";
import { useLocation, useSearch } from "wouter";
import { TransportRates } from "@/components/transport-rates";
import { Switch } from "@/components/ui/switch";
import { ArrowRight, Shirt, Weight, Truck } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useState, useRef, useEffect, useMemo } from "react";
import { useServices, useCreateService, useUpdateService, useDeleteService } from "@/hooks/use-services";
import { useForm, useWatch } from "react-hook-form";
import { localizedZodResolver as zodResolver } from "@/lib/validation";
import type { z } from "zod";
import { insertServiceSchema, type InsertService, type Service } from "@shared/schema";
import { useTranslation } from "react-i18next";
import { useCurrency } from "@/hooks/use-currency";
import {
  Plus,
  Zap,
  Clock,
  Check,
  ChevronsUpDown,
  Pencil,
  Trash2,
  Tag,
  Search,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  FormDescription,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { labelForCategory } from "@/lib/display-labels";

const DEFAULT_CATEGORIES = ["dry_cleaning", "laundry", "pressing", "ironing", "washing"];

const MembershipPlansPage = lazy(() => import("./membership-plans"));

export default function Services() {
  const { canWrite, canAccess } = useAuth();
  const { data: services, isLoading } = useServices();
  const [createOpen, setCreateOpen] = useState(false);
  const [editService, setEditService] = useState<Service | null>(null);
  const [deleteService, setDeleteService] = useState<Service | null>(null);
  const { t, i18n } = useTranslation();
  const { getSymbol } = useCurrency();
  const symbol = getSymbol();
  const [,navigate] = useLocation();
  const [created,setCreated]=useState<Service>();
  const view = new URLSearchParams(useSearch()).get("view");
  const transport = view === "transport";
  const showPlans = view === "plans" && canAccess("memberships");
  const [unit,setUnit]=useState("all");
  const toggle=useUpdateService();
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [expressOnly, setExpressOnly] = useState(false);
  const { mutate: deleteMutate, isPending: isDeleting } = useDeleteService();

  const existingCategories = services
    ? Array.from(new Set(services.map((s) => s.category?.trim()).filter(Boolean)))
    : [];
  const allCategories = Array.from(new Set([...DEFAULT_CATEGORIES, ...existingCategories]));

  const grouped = useMemo(() => {
    const groups: Record<string, Service[]> = Object.create(null);
    const normalizedSearch = search.trim().toLocaleLowerCase(i18n.language);
    services?.filter((service) => {
      const matchesCategory = categoryFilter === "all" || categoryFilter === `category:${service.category?.trim() || ""}`;
      const matchesExpress = !expressOnly || service.expressAvailable;
      const searchable = `${service.name} ${service.description || ""}`.toLocaleLowerCase(i18n.language);
      return (unit==="all" || service.unit===unit) && matchesCategory && matchesExpress && (!normalizedSearch || searchable.includes(normalizedSearch));
    }).forEach((s) => {
      const cat = s.category?.trim() || "";
      if (!groups[cat]) groups[cat] = [];
      groups[cat].push(s);
    });
    return groups;
  }, [services, search, categoryFilter, unit, expressOnly, i18n.language, t]);

  const formatAmount = (value: string | number) =>
    Number(value).toLocaleString(i18n.language, { minimumFractionDigits: 0, maximumFractionDigits: 2 });

  const unitLabel = (unit: string) => unit === "piece" ? t("unit_piece", "Pièce") : unit === "kg" ? "kg" : unit;

  function handleDelete() {
    if (!deleteService) return;
    deleteMutate(deleteService.id, {
      onSuccess: () => setDeleteService(null),
    });
  }

  const header = (newPlan?: () => void) => <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-xl font-bold text-[#082D5B] dark:text-white sm:text-3xl">{t("services_rates")}</h1>
        {canWrite("orders") && <Button className="ml-auto sm:hidden" size="icon" variant="outline" aria-label={t("new_order")} onClick={()=>navigate("/orders?create=true")}><ArrowRight size={16}/></Button>}
        {newPlan && <Button onClick={newPlan} aria-label={t("new_formula")} data-testid="create-membership-plan">
          <Plus size={16}/><span className="hidden sm:inline">{t("new_formula")}</span>
        </Button>}
        {!transport && !showPlans && <>
        <Dialog open={createOpen} onOpenChange={setCreateOpen}>
          <DialogTrigger asChild>
            <Button disabled={!canWrite("services")} data-testid="button-add-service" aria-label={t("add_service")} className="shadow-lg shadow-primary/25">
              <Plus className="w-4 h-4" /> <span className="hidden sm:inline">{t("add_service")}</span>
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-[520px] max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{t("add_new_service")}</DialogTitle>
            </DialogHeader>
            <ServiceForm onSuccess={v=>{setCreateOpen(false);setCreated(v)}} categories={allCategories} />
          </DialogContent>
        </Dialog>
        </>}
      </div>
      <nav aria-label={t("services_rates")} className="flex items-center justify-between gap-1 border-b text-xs font-semibold sm:justify-start sm:gap-5 sm:text-sm">
        {([
          ["catalogue", Tag, "catalogue", "catalogue"],
          ["plans", Layers, "member_plans", "plans_short"],
          ["transport", Truck, "transport_tab", "transport_tab"],
        ] as const).map(([id, Icon, label, short]) => {
          if (id === "plans" && !canAccess("memberships")) return null;
          const selected = id === (transport ? "transport" : showPlans ? "plans" : "catalogue");
          return <button key={id} aria-current={selected ? "page" : undefined} data-testid={`services-${id}`}
            onClick={() => navigate(id === "catalogue" ? "/services" : "/services?view=" + id)}
            className={"flex min-h-11 items-center gap-1 border-b-2 py-3 sm:gap-2 " + (selected ? "border-primary text-primary" : "border-transparent text-muted-foreground")}>
            <Icon className="hidden min-[370px]:block" size={16}/>
            <span className="sm:hidden">{t(short)}</span><span className="hidden sm:inline">{t(label)}</span>
            {id === "catalogue" && <Badge className="hidden lg:inline" variant="secondary">{services?.length??0}</Badge>}
          </button>;
        })}
        {canWrite("orders") && <Button variant="ghost" aria-label={t("new_order")} className="hidden px-2 text-primary sm:ml-auto sm:flex" onClick={()=>navigate("/orders?create=true")}><span className="hidden lg:inline">{t("new_order")}</span><ArrowRight size={16}/></Button>}
      </nav>
    </>;

  return (
    <div className="space-y-6 page-fade-in" data-testid="services-page-redesign">
      {showPlans ? <MembershipPlansPage renderHeader={header}/> : <>
      {header()}
      {created?.active&&canWrite("orders")&&!transport&&<div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-medium text-emerald-900">
        {created.name}<Button onClick={()=>navigate("/orders?create=true&service="+created.id)}><Plus size={16}/>{t("add_order")}</Button>
      </div>}
      {transport?<TransportRates/>:<>
      {!!services?.length && (
        <section className="grid gap-3 rounded-2xl border border-[#082D5B]/10 bg-card p-3 shadow-sm lg:grid-cols-[minmax(160px,1fr)_180px_auto_auto] md:items-center">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t("search_services", "Rechercher un service")} className="pl-9" data-testid="input-search-services" />
          </div>
          <Select value={categoryFilter} onValueChange={setCategoryFilter}>
            <SelectTrigger data-testid="select-service-category-filter"><SelectValue placeholder={t("category", "Catégorie")} /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("all_categories", "Toutes les catégories")}</SelectItem>
              <SelectItem value="category:">{t("uncategorized")}</SelectItem>
              {existingCategories.map((category) => (
                <SelectItem key={category} value={`category:${category}`}>{labelForCategory(category, t)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="grid grid-cols-3 rounded-lg bg-muted p-1">
            {["all","piece","kg"].map(k=><button type="button" key={k} onClick={()=>setUnit(k)} aria-pressed={unit===k} className={"rounded-md px-2 py-2 text-xs font-semibold "+(unit===k?"bg-background text-primary shadow-sm":"text-muted-foreground")}>{t("filter_"+k)}</button>)}
          </div>
          <Button type="button" variant={expressOnly ? "default" : "outline"} onClick={() => setExpressOnly((value) => !value)} aria-pressed={expressOnly} data-testid="button-filter-express">
            <Zap className="mr-2 h-4 w-4" /> {t("express")}
          </Button>
        </section>
      )}

      {isLoading ? (
        <div className="space-y-6">
          {[1, 2].map((g) => (
            <div key={g} className="space-y-2">
              <Skeleton className="h-5 w-28 rounded" />
              {[1, 2, 3].map((i) => <Skeleton key={i} className="h-12 rounded" />)}
            </div>
          ))}
        </div>
      ) : !services?.length ? (
        <div className="rounded-2xl border border-dashed border-[#082D5B]/20 bg-card px-6 py-16 text-center text-muted-foreground">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <Tag className="h-7 w-7" />
          </div>
          <p className="font-semibold text-[#082D5B]">{t("no_services_yet", "Aucun service configuré")}</p>
          <p className="mt-1 text-sm">{t("add_service")}</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border bg-card shadow-sm">
          <div className="hidden grid-cols-[1.7fr_1fr_1fr_.65fr_.7fr_.5fr_122px] gap-3 bg-[#082D5B] px-4 py-3 text-xs font-semibold text-white lg:grid">
            {["service","category","price","duration","express","active","actions"].map(k=><span key={k}>{t(k)}</span>)}
          </div>
          {!Object.keys(grouped).length&&<p className="p-6 text-center">{t("no_service_found")}</p>}
          {Object.entries(grouped).flatMap(([category,items])=>items.map(service=>{
            const Icon=service.unit==="kg"?Weight:Shirt;
            return <div key={service.id} data-testid={`card-service-${service.id}`} className="grid grid-cols-2 items-center gap-3 border-t p-4 text-sm hover:bg-primary/[.025] lg:grid-cols-[1.7fr_1fr_1fr_.65fr_.7fr_.5fr_122px]">
              <div className="col-span-2 flex min-w-0 items-center gap-3 lg:col-span-1">
                <span className={"rounded-xl p-2 "+(service.unit==="kg"?"bg-emerald-50 text-emerald-700":"bg-violet-50 text-violet-600")}><Icon size={22}/></span>
                <div className="min-w-0 break-words"><strong data-testid={`text-service-name-${service.id}`}>{service.name}</strong>
                  {service.description&&<p data-testid={`text-service-description-${service.id}`} className="text-xs text-muted-foreground">{service.description}</p>}
                </div>
              </div>
              <span className="break-words text-xs text-muted-foreground" data-testid={`text-service-category-${service.id}`}>{labelForCategory(category,t)}</span>
              <div><strong data-testid={`text-service-price-${service.id}`}>{formatAmount(service.price)} {symbol}</strong>
                <p className="text-xs text-muted-foreground">/ {unitLabel(service.unit)} {service.unit==="kg"&&Number(service.minimumCharge)>0&&<span data-testid={`text-min-charge-${service.id}`}> · {t("min")} {formatAmount(service.minimumCharge!)}</span>}</p>
              </div>
              <span className="flex items-center gap-1 text-xs text-muted-foreground" data-testid={`text-duration-${service.id}`}><Clock size={14}/>{service.estimatedDuration?service.estimatedDuration+" "+t(service.durationUnit==="days"?"days":"hours"):"—"}</span>
              <span>{service.expressAvailable?<Badge className="border-0 bg-orange-50 text-orange-800" data-testid={`badge-express-${service.id}`}><Zap size={13}/> +{Number(service.expressSurcharge)} %</Badge>:"—"}</span>
              <Switch checked={!!service.active} disabled={!canWrite("services")||toggle.isPending} aria-label={t("active")+" · "+service.name} onCheckedChange={active=>{setCreated(undefined);toggle.mutate({id:service.id,active})}}/>
              <div className="flex justify-end gap-1">
                <Button variant="ghost" size="icon" aria-label={t("edit_service")} disabled={!canWrite("services")} onClick={()=>setEditService(service)} data-testid={`button-edit-service-${service.id}`}><Pencil size={16}/></Button>
                <Button variant="ghost" size="icon" aria-label={t("delete")} disabled={!canWrite("services")} onClick={()=>setDeleteService(service)} data-testid={`button-delete-service-${service.id}`}><Trash2 size={16}/></Button>
                {canWrite("orders")&&<Button variant="secondary" className="bg-primary/10 text-primary" size="icon" disabled={!service.active} title={t("add_order")} aria-label={t("add_order")+" · "+service.name} onClick={()=>navigate("/orders?create=true&service="+service.id)}><Plus size={18}/></Button>}
              </div>
            </div>
          }))}
        </div>
      )}
      </>}
      <Dialog open={!!editService} onOpenChange={(open) => { if (!open) setEditService(null); }}>
        <DialogContent className="sm:max-w-[520px] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("edit_service")}</DialogTitle>
          </DialogHeader>
          {editService && (
            <ServiceForm
              key={editService.id}
              service={editService}
              onSuccess={() => setEditService(null)}
              categories={allCategories}
            />
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteService} onOpenChange={(open) => { if (!open) setDeleteService(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("delete_service_title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("delete_service_confirm", { name: deleteService?.name })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-delete">{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-destructive text-destructive-foreground"
              disabled={isDeleting}
              data-testid="button-confirm-delete"
            >
              {isDeleting ? t("deleting") : t("delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      </>}
    </div>
  );
}

function CreatableCategorySelect({
  value,
  onChange,
  categories,
}: {
  value: string;
  onChange: (val: string) => void;
  categories: string[];
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open && inputRef.current) {
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [open]);

  const filtered = categories.filter((c) =>
    c.toLowerCase().includes(search.toLowerCase())
  );
  const showCreate =
    search.trim() !== "" &&
    !categories.some((c) => c.toLowerCase() === search.trim().toLowerCase());

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          type="button"
          role="combobox"
          aria-label={t("service_category_optional")}
          aria-expanded={open}
          className="w-full justify-between font-normal"
          data-testid="select-category"
        >
          {labelForCategory(value, t)}
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
        <div className="p-2">
          <Input
            ref={inputRef}
            placeholder={t("search_or_create_category")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            data-testid="input-category-search"
          />
        </div>
        <div className="max-h-48 overflow-y-auto p-1">
          {!search.trim() && (
            <button
              type="button"
              className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-sm hover-elevate"
              onClick={() => { onChange(""); setOpen(false); setSearch(""); }}
              data-testid="option-service-no-category"
            >
              {!value && <Check className="h-3 w-3 text-primary" />}
              {t("uncategorized")}
            </button>
          )}
          {filtered.map((cat) => (
            <button
              type="button"
              key={cat}
              className="flex items-center gap-2 w-full px-2 py-1.5 text-sm rounded-md hover-elevate cursor-pointer"
              onClick={() => {
                onChange(cat);
                setOpen(false);
                setSearch("");
              }}
              data-testid={`option-category-${cat.toLowerCase().replace(/\s+/g, "-")}`}
            >
              {value === cat && <Check className="w-3 h-3 text-primary" />}
              <span className={value === cat ? "font-medium" : ""}>{labelForCategory(cat, t)}</span>
            </button>
          ))}
          {showCreate && (
            <button
              type="button"
              className="flex items-center gap-2 w-full px-2 py-1.5 text-sm rounded-md hover-elevate cursor-pointer text-primary"
              onClick={() => {
                onChange(search.trim());
                setOpen(false);
                setSearch("");
              }}
              data-testid="button-create-category"
            >
              <Plus className="w-3 h-3" />
              {t("create_category")}: "{search.trim()}"
            </button>
          )}
          {search.trim() && filtered.length === 0 && !showCreate && (
            <p className="text-sm text-muted-foreground text-center py-2">{t("no_results")}</p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function ServiceForm({ onSuccess, categories, service }: { onSuccess: (saved: Service) => void; categories: string[]; service?: Service }) {
  const { mutate: createMutate, isPending: isCreating } = useCreateService();
  const { mutate: updateMutate, isPending: isUpdating } = useUpdateService();
  const { t } = useTranslation();
  const { getSymbol } = useCurrency();
  const symbol = getSymbol();
  const {userRole,user}=useAuth();
  const cache=useQueryClient();
  const [changes,setChanges]=useState<Record<number,boolean>>({});
  const {data:plans=[]}=useQuery<Array<{id:number;name:string;services:{id:number}[]}>>({
    queryKey:["/api/subscription-plans"],
    enabled:(userRole==="owner"||userRole==="manager")&&(!user?.saas||hasSaasFeature(user.saas.plan,"memberships")),
  });
  function complete(saved:Service){
    if(Object.keys(changes).length){
      for(const key of ["/api/subscription-plans","customer-subscription-status","/api/customer-subscription-summaries"])
        void cache.invalidateQueries({queryKey:[key]});
    }
    onSuccess(saved);
  }
  const isEditing = !!service;
  const isPending = isCreating || isUpdating;

  const form = useForm<z.input<typeof insertServiceSchema>, unknown, InsertService>({
    resolver: zodResolver(insertServiceSchema),
    defaultValues: {
      name: service?.name || "",
      description: service?.description || "",
      unit: service?.unit || "piece",
      price: service?.price || "0",
      category: service?.category?.trim() || "",
      active: service?.active ?? true,
      minimumCharge: service?.minimumCharge || undefined,
      estimatedDuration: service?.estimatedDuration || undefined,
      durationUnit: service?.durationUnit || "hours",
      expressAvailable: service?.expressAvailable ?? false,
      expressSurcharge: service?.expressSurcharge || undefined,
    },
  });

  const unitValue = useWatch({ control: form.control, name: "unit" });
  const expressAvailable = useWatch({ control: form.control, name: "expressAvailable" });

  function onSubmit(data: InsertService) {
    if (!data.name.trim() || !data.price || Number(data.price)<0 || Number(data.minimumCharge)<0){
      form.setError("name",{message:t("service_invalid")});return;
    }
    const payload: any = { ...data, name:data.name.trim(),
      planChanges:Object.entries(changes).map(([id,included])=>({id:Number(id),included})) };
    if (data.unit !== "kg" || !data.minimumCharge) payload.minimumCharge=null;
    if (!data.expressAvailable || !data.expressSurcharge) payload.expressSurcharge=null;
    if (!data.estimatedDuration) {
      payload.estimatedDuration=null;
      payload.durationUnit=null;
    }

    if (isEditing) {
      updateMutate({ id: service.id, ...payload } as any, {
        onSuccess: (saved) => {
          complete(saved);
        },
      });
    } else {
      createMutate(payload as InsertService, {
        onSuccess: (saved) => {
          form.reset();
          complete(saved);
        },
      });
    }
  }

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 pt-2">
        <FormField
          control={form.control}
          name="name"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t("service_name")}</FormLabel>
              <FormControl>
                <Input placeholder={t("service_name_placeholder")} {...field} data-testid="input-service-name" />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="description"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t("description")}</FormLabel>
              <FormControl>
                <Textarea
                  placeholder={t("service_description_placeholder")}
                  className="resize-none"
                  rows={2}
                  {...field}
                  value={field.value || ""}
                  data-testid="textarea-service-description"
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <div className="grid grid-cols-2 gap-4">
          <FormField
            control={form.control}
            name="price"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("price")} ({symbol})</FormLabel>
                <FormControl>
                  <Input type="number" step="0.01" placeholder="0.00" {...field} value={field.value.toString()} data-testid="input-service-price" />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="unit"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("unit")}</FormLabel>
                <Select onValueChange={field.onChange} value={field.value}>
                  <FormControl>
                    <SelectTrigger data-testid="select-unit">
                      <SelectValue placeholder={t("select_unit")} />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    <SelectItem value="piece">{t("unit_piece")}</SelectItem>
                    <SelectItem value="kg">{t("unit_kg")}</SelectItem>
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>

        {unitValue === "kg" && (
          <FormField
            control={form.control}
            name="minimumCharge"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("minimum_charge")} ({symbol})</FormLabel>
                <FormControl>
                  <Input
                    type="number"
                    step="0.01"
                    placeholder={t("minimum_charge_placeholder")}
                    {...field}
                    value={field.value?.toString() || ""}
                    onChange={(e) => field.onChange(e.target.value || undefined)}
                    data-testid="input-minimum-charge"
                  />
                </FormControl>
                <FormDescription>{t("minimum_charge_hint")}</FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
        )}

        <FormField
          control={form.control}
          name="category"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t("service_category_optional")}</FormLabel>
              <FormControl>
                <CreatableCategorySelect
                  value={field.value ?? ""}
                  onChange={field.onChange}
                  categories={categories}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <div className="grid grid-cols-2 gap-4">
          <FormField
            control={form.control}
            name="estimatedDuration"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("estimated_duration")}</FormLabel>
                <FormControl>
                  <Input
                    type="number"
                    min="1"
                    placeholder={t("duration_placeholder")}
                    {...field}
                    value={field.value?.toString() || ""}
                    onChange={(e) => field.onChange(e.target.value ? parseInt(e.target.value, 10) : undefined)}
                    data-testid="input-estimated-duration"
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="durationUnit"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("duration_unit")}</FormLabel>
                <Select onValueChange={field.onChange} value={field.value || "hours"}>
                  <FormControl>
                    <SelectTrigger data-testid="select-duration-unit">
                      <SelectValue />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    <SelectItem value="hours">{t("hours")}</SelectItem>
                    <SelectItem value="days">{t("days")}</SelectItem>
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>

        <div className="border rounded-md p-4 space-y-3">
          <FormField
            control={form.control}
            name="expressAvailable"
            render={({ field }) => (
              <FormItem className="flex items-center gap-3 space-y-0">
                <FormControl>
                  <Checkbox
                    checked={field.value ?? false}
                    onCheckedChange={field.onChange}
                    data-testid="checkbox-express-available"
                  />
                </FormControl>
                <div>
                  <FormLabel className="cursor-pointer">{t("express_service_available")}</FormLabel>
                </div>
              </FormItem>
            )}
          />
          {expressAvailable && (
            <FormField
              control={form.control}
              name="expressSurcharge"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("express_surcharge")}</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      step="1"
                      min="0"
                      max="100"
                      placeholder={t("surcharge_placeholder")}
                      {...field}
                      value={field.value?.toString() || ""}
                      onChange={(e) => field.onChange(e.target.value || undefined)}
                      data-testid="input-express-surcharge"
                    />
                  </FormControl>
                  <FormDescription>{t("express_surcharge_hint")}</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          )}
        </div>

        {!!plans.length&&<fieldset className="space-y-2 rounded-xl border p-3 text-sm">
          <legend className="px-1 font-medium">{t("plan_included")}</legend>
          {plans.map(plan=><label key={plan.id} className="flex items-center gap-2">
            <input type="checkbox" checked={changes[plan.id]??!!plan.services?.some(s=>s.id===service?.id)}
              onChange={e=>setChanges({...changes,[plan.id]:e.target.checked})}/>{plan.name}</label>)}
        </fieldset>}
        <Button type="submit" className="w-full mt-2" disabled={isPending} data-testid="button-save-service">
          {isPending ? t("saving") : isEditing ? t("update_service") : t("save_service")}
        </Button>
      </form>
    </Form>
  );
}
