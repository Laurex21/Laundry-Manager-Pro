import { z } from "zod";

// The dashboard needs only this contract, not the full database schema.
export const statsRoute = {
  get: {
    method: 'GET' as const,
    path: '/api/stats',
    responses: {
      200: z.object({
        totalOrders: z.number(),
        totalRevenue: z.number(),
        pendingOrders: z.number(),
        activeCustomers: z.number(),
      }),
    },
  },
};
