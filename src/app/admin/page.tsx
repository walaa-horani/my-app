import { Suspense } from "react";
import { PageShell, formatDateTime } from "@/app/_components/page-shell";
import { ResultError } from "@/app/_components/result-error";
import { getRequestCtx } from "@/lib/next-ctx";
import { listUsers } from "@/server/admin";
import { UserForms } from "./user-forms";

export default function AdminPage() {
  return (
    <PageShell title="Admin">
      <Suspense fallback={<p>Loading users…</p>}>
        <Users />
      </Suspense>
    </PageShell>
  );
}

async function Users() {
  // Authorization happens in the use-case (requireRole), not by rendering this page.
  const result = await listUsers(await getRequestCtx());
  if (!result.ok) return <ResultError error={result.error} />;

  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-left">
          <th>Email</th>
          <th>Role</th>
          <th>Status</th>
          <th>Created</th>
          <th>Actions</th>
        </tr>
      </thead>
      <tbody>
        {result.data.map((user) => (
          <tr key={user.id} className="border-t">
            <td>{user.email}</td>
            <td>{user.role}</td>
            <td>{user.status}</td>
            <td>{formatDateTime(user.createdAt)}</td>
            <td>
              <UserForms userId={user.id} role={user.role} status={user.status} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
