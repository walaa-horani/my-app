import type { NextRequest } from "next/server";
import { resultResponse } from "@/lib/http";
import { getRequestCtx } from "@/lib/next-ctx";
import { getBooking } from "@/server/bookings";

// GET /api/bookings/:id. MEMBER own, TRAINER own classes, ADMIN all; anything else is 404.
export async function GET(_request: NextRequest, ctx: RouteContext<"/api/bookings/[id]">) {
  const { id } = await ctx.params;
  return resultResponse(await getBooking(await getRequestCtx(), { id }));
}
