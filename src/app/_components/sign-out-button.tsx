import { signOutAction } from "@/actions/auth";

export function SignOutButton() {
  return (
    <form action={signOutAction}>
      <button type="submit" className="border rounded px-3 py-1 text-sm">
        Sign out
      </button>
    </form>
  );
}
