import type { NextRequest } from "next/server";
import { resultResponse } from "@/lib/http";
import { getRequestCtx } from "@/lib/next-ctx";
import { cancelBooking } from "@/server/bookings";

// POST /api/bookings/:id/cancel   header Idempotency-Key: <uuid>
export async function POST(request: NextRequest, ctx: RouteContext<"/api/bookings/[id]/cancel">) {
  const { id } = await ctx.params;
  const result = await cancelBooking(await getRequestCtx(), {
    idempotencyKey: request.headers.get("idempotency-key"),
    bookingId: id,
  });
  return resultResponse(result.body, result.status, result.replayed ? { "Idempotent-Replayed": "true" } : {});
}
