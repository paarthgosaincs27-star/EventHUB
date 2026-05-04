require("dotenv").config();

const path = require("path");
const express = require("express");
const cors = require("cors");
const session = require("express-session");
const passport = require("passport");
const GoogleStrategy = require("passport-google-oauth20").Strategy;
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const QRCode = require("qrcode");
const sqlite3 = require("sqlite3");
const { open } = require("sqlite");

const app = express();
const PORT = process.env.PORT || 5000;
const JWT_SECRET = process.env.JWT_SECRET || "eventhub-dev-secret";
const FRONTEND_URL = process.env.FRONTEND_URL || `http://localhost:${PORT}`;
const databasePath = process.env.VERCEL ? path.join("/tmp", "eventhub.sqlite") : path.join(__dirname, "eventhub.sqlite");

let db;
let databaseReady;

app.use(cors({ origin: true, credentials: true }));
app.use(express.json());
app.use(
  session({
    secret: process.env.SESSION_SECRET || "eventhub-session-secret",
    resave: false,
    saveUninitialized: false
  })
);
app.use(passport.initialize());
app.use(passport.session());
app.use(express.static(path.join(__dirname, "..", "frontend")));
app.use("/assets", express.static(path.join(__dirname, "..", "assets")));

function createToken(user) {
  return jwt.sign(
    { id: user.id, role: user.role, email: user.email, name: user.name },
    JWT_SECRET,
    { expiresIn: "7d" }
  );
}

function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    provider: user.provider
  };
}

function ticketCode() {
  const datePart = new Date().toISOString().slice(2, 10).replace(/-/g, "");
  const randomPart = Math.floor(1000 + Math.random() * 9000);
  return `EH-${datePart}-${randomPart}`;
}

async function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;

  if (!token) {
    return res.status(401).json({ message: "Login required." });
  }

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = await db.get("SELECT * FROM users WHERE id = ?", payload.id);

    if (!user) {
      return res.status(401).json({ message: "User not found." });
    }

    req.user = user;
    return next();
  } catch (error) {
    return res.status(401).json({ message: "Invalid or expired token." });
  }
}

function requireAdmin(req, res, next) {
  if (req.user.role !== "admin") {
    return res.status(403).json({ message: "Admin access required." });
  }

  return next();
}

async function setupDatabase() {
  if (db) {
    return db;
  }

  db = await open({
    filename: databasePath,
    driver: sqlite3.Database
  });

  await db.exec(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT,
      role TEXT NOT NULL CHECK(role IN ('admin', 'customer')) DEFAULT 'customer',
      provider TEXT NOT NULL DEFAULT 'email',
      google_id TEXT UNIQUE,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      venue TEXT NOT NULL,
      event_date TEXT NOT NULL,
      capacity INTEGER NOT NULL,
      price INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'planning',
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(created_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_code TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL,
      event_id INTEGER NOT NULL,
      ticket_type TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'issued',
      qr_payload TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(user_id) REFERENCES users(id),
      FOREIGN KEY(event_id) REFERENCES events(id)
    );

    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER,
      sender_id INTEGER NOT NULL,
      receiver_id INTEGER NOT NULL,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(event_id) REFERENCES events(id),
      FOREIGN KEY(sender_id) REFERENCES users(id),
      FOREIGN KEY(receiver_id) REFERENCES users(id)
    );
  `);

  await seedDatabase();
  return db;
}

function ensureDatabase() {
  if (!databaseReady) {
    databaseReady = setupDatabase();
  }

  return databaseReady;
}

app.use(async (req, res, next) => {
  try {
    await ensureDatabase();
    next();
  } catch (error) {
    next(error);
  }
});

async function seedDatabase() {
  const userCount = await db.get("SELECT COUNT(*) AS count FROM users");

  if (userCount.count === 0) {
    const adminPassword = await bcrypt.hash("Admin@12345", 10);
    const customerPassword = await bcrypt.hash("Customer@12345", 10);

    await db.run(
      "INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)",
      "EVENTHUB Admin",
      "admin@eventhub.com",
      adminPassword,
      "admin"
    );
    await db.run(
      "INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)",
      "Demo Customer",
      "customer@eventhub.com",
      customerPassword,
      "customer"
    );
  }

  const eventCount = await db.get("SELECT COUNT(*) AS count FROM events");

  if (eventCount.count === 0) {
    const admin = await db.get("SELECT id FROM users WHERE role = 'admin' LIMIT 1");
    const events = [
      ["TechWave Summit 2026", "Bengaluru Convention Centre", "2026-05-18", 1500, 2499, "live"],
      ["Founder Mixer", "Rooftop Hall", "2026-05-24", 420, 999, "planning"],
      ["Design Leaders Forum", "Online + Studio Stage", "2026-06-02", 800, 1499, "draft"]
    ];

    for (const item of events) {
      await db.run(
        "INSERT INTO events (title, venue, event_date, capacity, price, status, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)",
        item[0],
        item[1],
        item[2],
        item[3],
        item[4],
        item[5],
        admin.id
      );
    }
  }
}

passport.serializeUser((user, done) => done(null, user.id));
passport.deserializeUser(async (id, done) => {
  try {
    const user = await db.get("SELECT * FROM users WHERE id = ?", id);
    done(null, user);
  } catch (error) {
    done(error);
  }
});

if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) {
  passport.use(
    new GoogleStrategy(
      {
        clientID: process.env.GOOGLE_CLIENT_ID,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        callbackURL: process.env.GOOGLE_CALLBACK_URL || "/api/auth/google/callback"
      },
      async (accessToken, refreshToken, profile, done) => {
        try {
          const email = profile.emails?.[0]?.value;

          if (!email) {
            return done(null, false, { message: "Google account has no email." });
          }

          let user = await db.get("SELECT * FROM users WHERE email = ?", email);

          if (!user) {
            const result = await db.run(
              "INSERT INTO users (name, email, role, provider, google_id) VALUES (?, ?, ?, ?, ?)",
              profile.displayName || "Google User",
              email,
              "customer",
              "google",
              profile.id
            );
            user = await db.get("SELECT * FROM users WHERE id = ?", result.lastID);
          } else if (!user.google_id) {
            await db.run("UPDATE users SET google_id = ?, provider = ? WHERE id = ?", profile.id, "google", user.id);
            user = await db.get("SELECT * FROM users WHERE id = ?", user.id);
          }

          return done(null, user);
        } catch (error) {
          return done(error);
        }
      }
    )
  );
}

app.get("/health", (req, res) => {
  res.json({ status: "ok", app: "EVENTHUB API" });
});

app.post("/api/auth/register", async (req, res) => {
  const { name, email, password, role = "customer", adminInviteCode } = req.body;

  if (!name || !email || !password) {
    return res.status(400).json({ message: "Name, email, and password are required." });
  }

  const finalRole =
    role === "admin" && adminInviteCode === process.env.ADMIN_INVITE_CODE ? "admin" : "customer";
  const passwordHash = await bcrypt.hash(password, 10);

  try {
    const result = await db.run(
      "INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)",
      name,
      email.toLowerCase(),
      passwordHash,
      finalRole
    );
    const user = await db.get("SELECT * FROM users WHERE id = ?", result.lastID);
    res.status(201).json({ user: publicUser(user), token: createToken(user) });
  } catch (error) {
    res.status(409).json({ message: "Email already exists." });
  }
});

app.post("/api/auth/login", async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ message: "Email and password are required." });
  }

  const user = await db.get("SELECT * FROM users WHERE email = ?", email.toLowerCase());

  if (!user || !user.password_hash) {
    return res.status(401).json({ message: "Invalid login details." });
  }

  const validPassword = await bcrypt.compare(password, user.password_hash);

  if (!validPassword) {
    return res.status(401).json({ message: "Invalid login details." });
  }

  res.json({ user: publicUser(user), token: createToken(user) });
});

app.get("/api/auth/me", requireAuth, (req, res) => {
  res.json({ user: publicUser(req.user) });
});

app.get("/api/auth/google", (req, res, next) => {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    return res.status(501).json({
      message: "Google login is wired, but GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are not configured yet."
    });
  }

  return passport.authenticate("google", { scope: ["profile", "email"] })(req, res, next);
});

app.get(
  "/api/auth/google/callback",
  passport.authenticate("google", { failureRedirect: "/?login=google_failed" }),
  (req, res) => {
    const token = createToken(req.user);
    res.redirect(`${FRONTEND_URL}/?token=${token}`);
  }
);

app.get("/api/events", async (req, res) => {
  const events = await db.all(`
    SELECT e.*,
      COUNT(t.id) AS tickets_issued
    FROM events e
    LEFT JOIN tickets t ON t.event_id = e.id
    GROUP BY e.id
    ORDER BY e.event_date ASC
  `);
  res.json({ events });
});

app.post("/api/events", requireAuth, requireAdmin, async (req, res) => {
  const { title, venue, eventDate, capacity, price = 0, status = "planning" } = req.body;

  if (!title || !venue || !eventDate || !capacity) {
    return res.status(400).json({ message: "Title, venue, eventDate, and capacity are required." });
  }

  const result = await db.run(
    "INSERT INTO events (title, venue, event_date, capacity, price, status, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)",
    title,
    venue,
    eventDate,
    Number(capacity),
    Number(price),
    status,
    req.user.id
  );
  const event = await db.get("SELECT * FROM events WHERE id = ?", result.lastID);
  res.status(201).json({ event });
});

app.post("/api/tickets/register", requireAuth, async (req, res) => {
  const { eventId, ticketType = "General Access" } = req.body;
  const event = await db.get("SELECT * FROM events WHERE id = ?", eventId);

  if (!event) {
    return res.status(404).json({ message: "Event not found." });
  }

  const count = await db.get("SELECT COUNT(*) AS count FROM tickets WHERE event_id = ?", eventId);

  if (count.count >= event.capacity) {
    return res.status(409).json({ message: "Event capacity is full." });
  }

  const code = ticketCode();
  const payload = JSON.stringify({
    ticketCode: code,
    eventId: event.id,
    eventTitle: event.title,
    userId: req.user.id,
    issuedAt: new Date().toISOString()
  });
  const qrDataUrl = await QRCode.toDataURL(payload);

  const result = await db.run(
    "INSERT INTO tickets (ticket_code, user_id, event_id, ticket_type, qr_payload) VALUES (?, ?, ?, ?, ?)",
    code,
    req.user.id,
    event.id,
    ticketType,
    payload
  );
  const ticket = await db.get("SELECT * FROM tickets WHERE id = ?", result.lastID);

  res.status(201).json({ ticket, qrDataUrl });
});

app.get("/api/tickets/my", requireAuth, async (req, res) => {
  const tickets = await db.all(
    `
    SELECT t.*, e.title AS event_title, e.venue, e.event_date
    FROM tickets t
    JOIN events e ON e.id = t.event_id
    WHERE t.user_id = ?
    ORDER BY t.created_at DESC
    `,
    req.user.id
  );
  res.json({ tickets });
});

app.get("/api/admin/tickets", requireAuth, requireAdmin, async (req, res) => {
  const tickets = await db.all(`
    SELECT t.*, u.name AS customer_name, u.email AS customer_email, e.title AS event_title
    FROM tickets t
    JOIN users u ON u.id = t.user_id
    JOIN events e ON e.id = t.event_id
    ORDER BY t.created_at DESC
  `);
  res.json({ tickets });
});

app.post("/api/messages", requireAuth, async (req, res) => {
  const { receiverId, eventId = null, body } = req.body;

  if (!receiverId || !body) {
    return res.status(400).json({ message: "receiverId and body are required." });
  }

  const receiver = await db.get("SELECT id FROM users WHERE id = ?", receiverId);

  if (!receiver) {
    return res.status(404).json({ message: "Receiver not found." });
  }

  const result = await db.run(
    "INSERT INTO messages (event_id, sender_id, receiver_id, body) VALUES (?, ?, ?, ?)",
    eventId,
    req.user.id,
    receiverId,
    body
  );
  const message = await db.get("SELECT * FROM messages WHERE id = ?", result.lastID);
  res.status(201).json({ message });
});

app.get("/api/messages/:otherUserId", requireAuth, async (req, res) => {
  const otherUserId = Number(req.params.otherUserId);
  const messages = await db.all(
    `
    SELECT m.*, sender.name AS sender_name, receiver.name AS receiver_name
    FROM messages m
    JOIN users sender ON sender.id = m.sender_id
    JOIN users receiver ON receiver.id = m.receiver_id
    WHERE (m.sender_id = ? AND m.receiver_id = ?)
       OR (m.sender_id = ? AND m.receiver_id = ?)
    ORDER BY m.created_at ASC
    `,
    req.user.id,
    otherUserId,
    otherUserId,
    req.user.id
  );
  res.json({ messages });
});

app.get("/api/admin/stats", requireAuth, requireAdmin, async (req, res) => {
  const [events, users, tickets, messages, revenue] = await Promise.all([
    db.get("SELECT COUNT(*) AS count FROM events"),
    db.get("SELECT COUNT(*) AS count FROM users"),
    db.get("SELECT COUNT(*) AS count FROM tickets"),
    db.get("SELECT COUNT(*) AS count FROM messages"),
    db.get(`
      SELECT COALESCE(SUM(e.price), 0) AS total
      FROM tickets t
      JOIN events e ON e.id = t.event_id
    `)
  ]);

  res.json({
    stats: {
      totalEvents: events.count,
      totalUsers: users.count,
      ticketsIssued: tickets.count,
      totalMessages: messages.count,
      estimatedRevenue: revenue.total
    }
  });
});

app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "..", "frontend", "index.html"));
});

if (require.main === module) {
  ensureDatabase()
    .then(() => {
      app.listen(PORT, () => {
        console.log(`EVENTHUB backend running at http://localhost:${PORT}`);
      });
    })
    .catch((error) => {
      console.error("Failed to start EVENTHUB backend:", error);
      process.exit(1);
    });
}

module.exports = app;
