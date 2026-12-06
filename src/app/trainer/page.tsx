import { Suspense } from "react";
import { PageShell, formatDateTime } from "@/app/_components/page-shell";
import { ResultError } from "@/app/_components/result-error";
import { getRequestCtx } from "@/lib/next-ctx";
import { listClassBookings } from "@/server/bookings";
import { listMyClasses } from "@/server/classes";

export default function TrainerPage() {
  return (
    <PageShell title="My classes">
      <Suspense fallback={<p>Loading classes…</p>}>
        <MyClasses />
      </Suspense>
    </PageShell>
  );
}

async function MyClasses() {
  const ctx = await getRequestCtx();
  const result = await listMyClasses(ctx);
  if (!result.ok) return <ResultError error={result.error} />;
  if (result.data.length === 0) return <p>No classes.</p>;

  // Each list call is scoped to the trainer's own classes in the query.
  const bookingLists = await Promise.all(result.data.map((c) => listClassBookings(ctx, { id: c.id })));

  return (
    <ul className="flex flex-col gap-2">
      {result.data.map((c, i) => {
        const list = bookingLists[i];
        const confirmed = list.ok ? list.data.filter((b) => b.status === "confirmed") : [];
        return (
          <li key={c.id} className="border rounded p-2">
            <strong>{c.title}</strong> · {formatDateTime(c.startsAt)} · {confirmed.length}/{c.capacity} booked · {c.status}
            {confirmed.length > 0 && (
              <ul className="ml-4 list-disc text-sm">
                {confirmed.map((b) => (
                  <li key={b.id}>{b.memberEmail}</li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}
