import { Suspense } from "react";
import { PageShell, formatDateTime } from "@/app/_components/page-shell";
import { ResultError } from "@/app/_components/result-error";
import { getRequestCtx } from "@/lib/next-ctx";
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
  const result = await listMyClasses(await getRequestCtx());
  if (!result.ok) return <ResultError error={result.error} />;
  if (result.data.length === 0) return <p>No classes.</p>;

  return (
    <ul className="flex flex-col gap-2">
      {result.data.map((c) => (
        <li key={c.id} className="border rounded p-2">
          <strong>{c.title}</strong> · {formatDateTime(c.startsAt)} · capacity {c.capacity} · {c.status}
        </li>
      ))}
    </ul>
  );
}
