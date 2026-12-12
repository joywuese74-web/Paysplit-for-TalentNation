const express = require("express");
const { z } = require("zod");
const pool = require("../db/pool");
const { requireAuth } = require("../middleware/auth");

// In-app notifications (PRD: users are notified in the app).
// PaySplit already SAVES them (salary received, split done, transfer sent/failed, KYC approved...);
// these routes let the bell and the dashboard card show them.
const router = express.Router();
router.use(requireAuth);

// GET /api/notifications: my latest 20, newest first, plus how many are unread
router.get("/", async (req, res) => {
  const rows = (await pool.query(
    `SELECT id, type, title, body, read_at, created_at FROM notifications
     WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20`,
    [req.user.id]
  )).rows;
  const unread = (await pool.query(
    "SELECT COUNT(*) AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL", [req.user.id]
  )).rows[0];
  res.json({
    unreadCount: Number(unread.n),
    items: rows.map((n) => ({
      id: n.id, type: n.type, title: n.title, body: n.body, read: Boolean(n.read_at), createdAt: n.created_at,
    })),
  });
});

// POST /api/notifications/read-all: mark everything as read
router.post("/read-all", async (req, res) => {
  await pool.query("UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL", [req.user.id]);
  res.json({ unreadCount: 0 });
});

// POST /api/notifications/:id/read: mark one as read (only my own)
router.post("/:id/read", async (req, res) => {
  if (!z.string().uuid().safeParse(req.params.id).success) return res.status(404).json({ errors: ["Notification not found."] });
  await pool.query(
    "UPDATE notifications SET read_at = COALESCE(read_at, now()) WHERE id = $1 AND user_id = $2",
    [req.params.id, req.user.id]
  );
  res.json({ ok: true });
});

module.exports = router;
