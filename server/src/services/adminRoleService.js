const { withTransaction } = require("../db/tx");

// Giving and removing admin access. Only an admin can call these (the route checks that).
// The rules:
//   - you find the person by their email
//   - the person is notified straight away (in-app notification)
//   - you can't remove your own access, and the LAST admin can't be removed
//   - every change is written to the audit log

class RoleError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const fullName = (p) => `${p.first_name} ${p.last_name}`.trim();

async function grantAdmin(actor, email) {
  return withTransaction(async (client) => {
    const found = await client.query("SELECT * FROM profiles WHERE lower(email) = lower($1) FOR UPDATE", [email]);
    const person = found.rows[0];
    if (!person) throw new RoleError(404, "No PaySplit user has that email. They need to sign up first.");
    if (person.role === "admin") throw new RoleError(409, `${fullName(person)} is already an admin.`);

    await client.query("UPDATE profiles SET role = 'admin' WHERE id = $1", [person.id]);
    await client.query(
      `INSERT INTO notifications (user_id, type, title, body) VALUES ($1, 'role.admin_granted', 'You are now a PaySplit admin', $2)`,
      [person.id, `${fullName(actor)} gave you admin access. Open the Admin tab, or sign in at /admin/login, to manage users.`]
    );
    await client.query(
      "INSERT INTO audit_logs (actor_id, action, target_type, target_id, metadata) VALUES ($1, 'admin.granted', 'profile', $2, $3)",
      [actor.id, person.id, JSON.stringify({ email: person.email })]
    );
    return { id: person.id, name: fullName(person), email: person.email, role: "admin" };
  });
}

async function revokeAdmin(actor, userId) {
  if (userId === actor.id) throw new RoleError(400, "You can't remove your own admin access. Ask another admin to do it.");

  return withTransaction(async (client) => {
    // Lock every admin row, so two admins removing each other at the same moment can't leave PaySplit with none
    const admins = (await client.query("SELECT id, first_name, last_name, email FROM profiles WHERE role = 'admin' ORDER BY id FOR UPDATE")).rows;
    const person = admins.find((a) => a.id === userId);
    if (!person) throw new RoleError(404, "That person isn't an admin.");
    if (admins.length <= 1) throw new RoleError(400, "PaySplit must always have at least one admin.");

    await client.query("UPDATE profiles SET role = 'user' WHERE id = $1", [userId]);
    await client.query(
      `INSERT INTO notifications (user_id, type, title, body) VALUES ($1, 'role.admin_removed', 'Your admin access was removed', $2)`,
      [userId, `${fullName(actor)} removed your admin access. Your own PaySplit account is not affected.`]
    );
    await client.query(
      "INSERT INTO audit_logs (actor_id, action, target_type, target_id, metadata) VALUES ($1, 'admin.removed', 'profile', $2, $3)",
      [actor.id, userId, JSON.stringify({ email: person.email })]
    );
    return { id: userId, name: fullName(person), email: person.email, role: "user" };
  });
}

module.exports = { grantAdmin, revokeAdmin, RoleError };
