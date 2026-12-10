const { createClient } = require("@supabase/supabase-js");

// Server-side Supabase client, used for sign-up, login and checking tokens.
// We don't store sessions on the server: each request brings its own token.
const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_PUBLISHABLE_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } }
);

module.exports = supabase;