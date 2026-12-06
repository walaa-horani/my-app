import { readJsonObject, resultResponse } from "@/lib/http";
import { getRequestCtx } from "@/lib/next-ctx";
import { bookClass, listMyBookings } from "@/server/bookings";

// POST /api/bookings   header Idempotency-Key: <uuid>   body { "classId": "<uuid>" }
// Auth, role, rate limit, Zod and idempotency are all enforced in the use-case.
export async function POST(request: Request) {
  const ctx = await getRequestCtx();
  const body = await readJsonObject(request);
  const result = await bookClass(ctx, {
    idempotencyKey: request.headers.get("idempotency-key"),
    classId: body?.classId,
  });
  return resultResponse(result.body, result.status, result.replayed ? { "Idempotent-Replayed": "true" } : {});
}

// GET /api/bookings: the signed-in member's own bookings.
export async function GET() {
  return resultResponse(await listMyBookings(await getRequestCtx()));
}
