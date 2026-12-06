import { redirect } from "next/navigation";
import type { AppErrorBody } from "@/lib/result";

/** Renders a use-case error on a page. Signed-out users go to sign-in. */
export function ResultError({ error }: { error: AppErrorBody }) {
  if (error.code === "UNAUTHENTICATED") redirect("/sign-in");
  return (
    <p role="alert" className="text-red-600">
      {error.code === "FORBIDDEN" ? "You do not have access to this page." : error.message}
    </p>
  );
}
