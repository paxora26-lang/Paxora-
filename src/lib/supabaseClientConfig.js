// Client-side Supabase config.
// The anon key is public by design (protected by RLS, not secrecy).
// Used for zero-credit direct-to-Supabase sync from the browser.
// Prefers VITE_ env vars (for independent deployment); falls back to the
// current project values so nothing breaks before the migration completes.
const DEFAULT_SUPABASE_URL = "https://ufrfgzyejlewkjvlnzib.supabase.co";
const DEFAULT_SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVmcmZnenllamxld2tqdmxuemliIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODYyOTAwNzAsImV4cCI6MjEwMTg2NjA3MH0.6SMZxhs67ngXuuXbOy9iFheJzC-6Mzrei1gX_iWR_kA";

export const SUPABASE_URL = import.meta.env?.VITE_SUPABASE_URL || DEFAULT_SUPABASE_URL;
export const SUPABASE_ANON_KEY = import.meta.env?.VITE_SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY;