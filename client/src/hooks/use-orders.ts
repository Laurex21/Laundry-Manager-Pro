import { clientTimeZoneHeaders } from "@/lib/queryClient";
import i18n from "i18next";
import { invalidateFinancialQueries } from "@/lib/financial-queries";
import { useTranslation } from "react-i18next";
import { accessCopy, failureKind, requireOk } from "@/lib/access-feedback";
import { recordOnboardingAction } from "@/lib/onboarding-events";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, buildUrl, type createOrderWithItemsSchema } from "@shared/routes";
import { z } from "zod";
import { useToast } from "@/hooks/use-toast";

type CreateOrderInput = z.infer<typeof createOrderWithItemsSchema>;

export function useOrders(enabled = true) {
  return useQuery({
    queryKey: [api.orders.list.path],
    staleTime: 15000,
    enabled,
    queryFn: async ({ signal }) => {
      const res = await fetch(api.orders.list.path, { credentials: "include", signal });
      if (!res.ok) throw new Error("Failed to fetch orders");
      return api.orders.list.responses[200].parse(await res.json());
    },
  });
}

export function useOrder(id: number, fresh = false) {
  return useQuery({
    queryKey: [api.orders.get.path, id],
    queryFn: async ({ signal }) => {
      const url = buildUrl(api.orders.get.path, { id });
      const res = await fetch(url, { credentials: "include", signal });
      await requireOk(res);
      return api.orders.get.responses[200].parse(await res.json());
    },
    enabled: !!id,
    refetchOnMount: fresh ? "always" : true,
  });
}

export function useCreateOrder() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  return useMutation({
    mutationFn: async (data: CreateOrderInput) => {
      const res = await fetch(api.orders.create.path, {
        method: "POST",
        headers: { ...clientTimeZoneHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify(data),
        credentials: "include",
      });

      if (!res.ok) {
        const error = await res.json().catch(() => null);
        throw new Error(error?.message || "Failed to create order");
      }
      return api.orders.create.responses[201].parse(await res.json());
    },
    onSuccess: () => {
      recordOnboardingAction("order");
      queryClient.invalidateQueries({ queryKey: ["/api/workshop"] });
      queryClient.invalidateQueries({ queryKey: ["/api/production-cycles/candidates"] });
      queryClient.invalidateQueries({ queryKey: [api.orders.list.path] });
      void invalidateFinancialQueries(queryClient);
      toast({ title: i18n.t("intake_saved") });
    },
    onError: (error) => {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    },
  });
}

export function useUpdateOrderStatus() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { i18n } = useTranslation();
  const copy = accessCopy(i18n.language);

  return useMutation({
    mutationFn: async ({
      id,
      status,
      paymentStatus,
      machineId,
      weightProcessed,
      cycleDurationMinutes,
    }: {
      id: number;
      status: string;
      paymentStatus?: string;
      machineId?: number;
      weightProcessed?: string;
      cycleDurationMinutes?: number;
    }) => {
      const url = buildUrl(api.orders.updateStatus.path, { id });
      const res = await fetch(url, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, paymentStatus, machineId, weightProcessed, cycleDurationMinutes }),
        credentials: "include",
      });

      await requireOk(res);
      return api.orders.updateStatus.responses[200].parse(await res.json());
    },
    onSuccess: (data) => {
      recordOnboardingAction("status");
      queryClient.invalidateQueries({ queryKey: ["/api/workshop"] });
      queryClient.invalidateQueries({ queryKey: ["/api/production-cycles/candidates"] });
      queryClient.invalidateQueries({ queryKey: [api.orders.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.orders.get.path, data.id] });
      void invalidateFinancialQueries(queryClient);
      toast({ title: copy.updated });
    },
    onError: (error) => {
      toast({ title: copy.error, description: copy[failureKind(error)], variant: "destructive" });
    },
  });
}
