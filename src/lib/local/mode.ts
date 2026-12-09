// Local mode: Digital Gogo runs without Supabase. Data, accounts and files are stored on this machine.
// It is on whenever the Supabase URL or anon key is missing or still the .env.example placeholder.
const unset = (v: string | undefined) => !v || /YOUR-PROJECT|your-anon-key|example\.supabase\.co/i.test(v);

export const LOCAL_MODE = unset(process.env.NEXT_PUBLIC_SUPABASE_URL) || unset(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
export const SESSION_COOKIE = "gogo_session";
