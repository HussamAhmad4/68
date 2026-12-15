// Supabase project settings for accounts. Both values are public by design (they ship in the web page);
// the database's privacy rules (supabase/setup.sql) decide who can read what.
// Leave them empty and the app works as before, saved only on this phone.
// NEVER put the service_role key here.
window.HR_CONFIG = {
  url: "",      // e.g. "https://abcdefghijkl.supabase.co"
  anonKey: "",  // Project Settings -> API -> "anon public" key
};
