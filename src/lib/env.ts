// Environment access with the names Supabase's Vercel integration sets, plus the newer key names.

function first(...names: string[]): string | undefined {
  for (const name of names) {
    const value = process.env[name];
    if (value) return value;
  }
  return undefined;
}

function required(label: string, value: string | undefined): string {
  if (!value) {
    throw new Error(
      `Missing ${label}. Copy .env.example to .env.local (or run \`vercel env pull\`) and fill it in.`,
    );
  }
  return value;
}

// NEXT_PUBLIC_* values must be referenced literally so Next.js can inline them in client bundles.
export function supabaseUrl(): string {
  return required("NEXT_PUBLIC_SUPABASE_URL", process.env.NEXT_PUBLIC_SUPABASE_URL);
}

export function supabasePublishableKey(): string {
  return required(
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
}

/** Server-only secret key (bypasses RLS). Never import this into client code. */
export function supabaseSecretKey(): string {
  return required(
    "SUPABASE_SECRET_KEY",
    first("SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY"),
  );
}

export function siteUrl(): string {
  const explicit = first("NEXT_PUBLIC_SITE_URL", "SITE_URL");
  if (explicit) return explicit.replace(/\/$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL && process.env.VERCEL_ENV === "production") {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  }
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return "http://localhost:3000";
}
