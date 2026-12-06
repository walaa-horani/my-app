import { Suspense } from "react";
import { bookClassAction, cancelBookingAction } from "@/actions/bookings";
import { PageShell, formatDateTime } from "@/app/_components/page-shell";
import { ResultError } from "@/app/_components/result-error";
import { getRequestCtx } from "@/lib/next-ctx";
import { listMyBookings } from "@/server/bookings";
import { getMyMembership, listUpcomingClasses } from "@/server/classes";
import { IdempotentButton } from "./idempotent-button";

export default function MemberPage() {
  return (
    <PageShell title="Member">
      <Suspense fallback={<p>Loading…</p>}>
        <MemberDashboard />
      </Suspense>
    </PageShell>
  );
}

async function MemberDashboard() {
  const ctx = await getRequestCtx();
  const [membership, classes, bookings] = await Promise.all([
    getMyMembership(ctx),
    listUpcomingClasses(ctx),
    listMyBookings(ctx),
  ]);
  if (!membership.ok) return <ResultError error={membership.error} />;
  if (!classes.ok) return <ResultError error={classes.error} />;
  if (!bookings.ok) return <ResultError error={bookings.error} />;

  const m = membership.data;
  const booked = new Set(bookings.data.filter((b) => b.status === "confirmed").map((b) => b.classId));
  return (
    <>
      <section>
        <h2 className="font-semibold">Membership</h2>
        {m ? (
          <p>
            {m.plan} · until {formatDateTime(m.endsAt)} ·{" "}
            {m.classCredits === null ? "unlimited classes" : `${m.classCredits} credits left`}
          </p>
        ) : (
          <p>No valid membership.</p>
        )}
      </section>
      <section>
        <h2 className="font-semibold">Upcoming classes</h2>
        {classes.data.length === 0 ? (
          <p>No upcoming classes.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {classes.data.map((c) => (
              <li key={c.id} className="border rounded p-2 flex items-center justify-between gap-2">
                <span>
                  <strong>{c.title}</strong> · {formatDateTime(c.startsAt)}
                </span>
                {booked.has(c.id) ? (
                  <span className="text-sm">Booked</span>
                ) : (
                  <IdempotentButton action={bookClassAction} fieldName="classId" fieldValue={c.id} label="Book" />
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section>
        <h2 className="font-semibold">My bookings</h2>
        {bookings.data.length === 0 ? (
          <p>No bookings yet.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {bookings.data.map((b) => (
              <li key={b.id} className="border rounded p-2 flex items-center justify-between gap-2">
                <span>
                  <strong>{b.classTitle}</strong> · {formatDateTime(new Date(b.classStartsAt))} · {b.status}
                </span>
                {b.status === "confirmed" && (
                  <IdempotentButton action={cancelBookingAction} fieldName="bookingId" fieldValue={b.id} label="Cancel" />
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
