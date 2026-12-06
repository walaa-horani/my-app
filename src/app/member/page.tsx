import { Suspense } from "react";
import { PageShell, formatDateTime } from "@/app/_components/page-shell";
import { ResultError } from "@/app/_components/result-error";
import { getRequestCtx } from "@/lib/next-ctx";
import { getMyMembership, listUpcomingClasses } from "@/server/classes";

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
  const [membership, classes] = await Promise.all([getMyMembership(ctx), listUpcomingClasses(ctx)]);
  if (!membership.ok) return <ResultError error={membership.error} />;
  if (!classes.ok) return <ResultError error={classes.error} />;

  const m = membership.data;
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
              <li key={c.id} className="border rounded p-2">
                <strong>{c.title}</strong> · {formatDateTime(c.startsAt)}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
