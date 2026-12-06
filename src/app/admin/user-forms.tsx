"use client";

import { useActionState } from "react";
import { setUserRoleAction, setUserStatusAction } from "@/actions/admin";
import { ALL_ROLES, USER_STATUSES, type Role, type UserStatus } from "@/lib/auth/roles";

export function UserForms({ userId, role, status }: { userId: string; role: Role; status: UserStatus }) {
  const [roleState, roleAction, rolePending] = useActionState(setUserRoleAction, null);
  const [statusState, statusAction, statusPending] = useActionState(setUserStatusAction, null);
  const nextStatus = status === USER_STATUSES.ACTIVE ? USER_STATUSES.DISABLED : USER_STATUSES.ACTIVE;
  const message = [roleState, statusState].find((s) => s !== null);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <form action={roleAction} className="flex gap-1">
        <input type="hidden" name="userId" value={userId} />
        <select name="role" defaultValue={role} className="border rounded px-1">
          {ALL_ROLES.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
        <button type="submit" disabled={rolePending} className="border rounded px-2 text-sm">
          Set role
        </button>
      </form>
      <form action={statusAction}>
        <input type="hidden" name="userId" value={userId} />
        <input type="hidden" name="status" value={nextStatus} />
        <button type="submit" disabled={statusPending} className="border rounded px-2 text-sm">
          {nextStatus === USER_STATUSES.DISABLED ? "Disable" : "Enable"}
        </button>
      </form>
      {message && (
        <span role="status" className={`text-sm ${message.ok ? "text-green-700" : "text-red-600"}`}>
          {message.ok ? message.data.message : message.error.message}
        </span>
      )}
    </div>
  );
}
