import Link from "next/link";
import { signInAction } from "@/actions/auth";
import { CredentialsForm } from "@/app/_components/credentials-form";

export default function SignInPage() {
  return (
    <main className="mx-auto w-full max-w-3xl p-8 flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Sign in</h1>
      <CredentialsForm action={signInAction} submitLabel="Sign in" passwordAutoComplete="current-password" />
      <p className="text-sm">
        No account? <Link href="/register" className="underline">Register</Link>
      </p>
    </main>
  );
}
