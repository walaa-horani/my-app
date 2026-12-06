import Link from "next/link";

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-3xl p-8 flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Gym</h1>
      <nav className="flex gap-4">
        <Link href="/sign-in" className="underline">
          Sign in
        </Link>
        <Link href="/register" className="underline">
          Register
        </Link>
      </nav>
    </main>
  );
}
