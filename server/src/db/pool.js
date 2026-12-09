const { Pool } = require("pg");

// A pool keeps a few database connections ready and reuses them
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,   // read from .env, never written in code
  ssl: { rejectUnauthorized: false },           // Supabase requires an encrypted connection
});

module.exports = pool;