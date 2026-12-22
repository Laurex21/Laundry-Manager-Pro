import type { GarmentItem } from "@shared/schema";
import type { CheckAllInput } from "@shared/workshop";
import { apiRequest } from "./queryClient";

export function checkGarments(orderId:number, siteId:number, phase:CheckAllInput["phase"], items:GarmentItem[]) {
  const lines=items.map(item=>({
    id:item.id, quantity:item.quantity,
    expectedQuantity:phase==="quality"?item.qualityCheckedQuantity:item.handedOverQuantity
  }));
  return apiRequest("POST","/api/workshop/"+orderId+"/check-all",{siteId,phase,lines});
}
