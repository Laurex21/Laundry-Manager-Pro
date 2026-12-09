import { useTranslation } from "react-i18next";
import type { Control } from "react-hook-form";
import type { InsertCustomer } from "@shared/schema";
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export function CustomerReferrerField({ control, customers }: {
  control: Control<InsertCustomer>;
  customers: { id: number; name: string; phone: string }[];
}) {
  const { t } = useTranslation();
  return (
    <FormField
      control={control}
      name="referredByCustomerId"
      render={({ field }) => (
        <FormItem>
          <FormLabel>{t("referred_by", { defaultValue: "Referred by" })}</FormLabel>
          <Select value={field.value == null ? "none" : String(field.value)} onValueChange={(value) => field.onChange(value === "none" ? null : Number(value))}>
            <FormControl><SelectTrigger><SelectValue placeholder={t("no_referrer", { defaultValue: "No referrer" })} /></SelectTrigger></FormControl>
            <SelectContent>
              <SelectItem value="none">{t("no_referrer", { defaultValue: "No referrer" })}</SelectItem>
              {customers.map((customer) => <SelectItem key={customer.id} value={String(customer.id)}>{customer.name} · {customer.phone}</SelectItem>)}
            </SelectContent>
          </Select>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}
