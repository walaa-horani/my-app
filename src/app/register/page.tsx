import Link from "next/link";
import { registerAction } from "@/actions/auth";
import { CredentialsForm } from "@/app/_components/credentials-form";

export default function RegisterPage() {
  return (
    <main className="mx-auto w-full max-w-3xl p-8 flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Register</h1>
      <CredentialsForm action={registerAction} submitLabel="Create account" passwordAutoComplete="new-password" />
      <p className="text-sm">
        Already registered? <Link href="/sign-in" className="underline">Sign in</Link>
      </p>
    </main>
  );
}
