const pool = require("./pool");

// Run several database steps as ONE unit: either they ALL succeed, or NONE do.
// If anything throws, everything is undone (ROLLBACK).
async function withTransaction(work) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);   // do the steps
    await client.query("COMMIT");        // save them all
    return result;
  } catch (err) {
    await client.query("ROLLBACK");      // undo them all
    throw err;
  } finally {
    client.release();                    // give the connection back to the pool
  }
}

module.exports = { withTransaction };