const express = require("express");
const http = require("http");
const path = require("path");
const session = require("express-session");
const passport = require("passport");
const GoogleStrategy = require("passport-google-oauth20").Strategy;
const FacebookStrategy = require("passport-facebook").Strategy;
const { Pool } = require("pg");
const PgSession = require("connect-pg-simple")(session);
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000;
const BASE_URL = (process.env.APP_URL || "").replace(/\/$/, "");
const pool = process.env.DATABASE_URL
  ? new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_SSL === "false" ? false : { rejectUnauthorized: false } })
  : null;

app.set("trust proxy", 1);
app.use(express.static(path.join(__dirname, "public")));
app.get("/health", async (_req, res) => {
  let database = "not-configured";
  if (pool) {
    try { await pool.query("SELECT 1"); database = "ok"; }
    catch (_error) { database = "error"; }
  }
  res.status(database === "error" ? 503 : 200).json({ ok: database !== "error", game: "Brasil Vida RP", database });
});

let databaseReady = false;
async function initializeDatabase() {
  if (!pool) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS players (
      id BIGSERIAL PRIMARY KEY,
      provider TEXT NOT NULL,
      provider_id TEXT NOT NULL,
      email TEXT,
      name TEXT NOT NULL,
      money INTEGER NOT NULL DEFAULT 500,
      job TEXT NOT NULL DEFAULT 'Desempregado',
      x DOUBLE PRECISION NOT NULL DEFAULT 0,
      z DOUBLE PRECISION NOT NULL DEFAULT 8,
      rot DOUBLE PRECISION NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      gender TEXT NOT NULL DEFAULT 'masculino',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(provider, provider_id)
    )
  `);
  await pool.query("ALTER TABLE players ADD COLUMN IF NOT EXISTS gender TEXT NOT NULL DEFAULT 'masculino'");
  databaseReady = true;
}

function savePlayer(player) {
  if (!pool || !databaseReady || !player.accountId) return Promise.resolve();
  return pool.query(
    "UPDATE players SET money=$1, job=$2, x=$3, z=$4, rot=$5, gender=$6, updated_at=NOW() WHERE id=$7",
    [player.money, player.job, player.x, player.z, player.rot, player.gender, player.accountId]
  );
}

async function findOrCreateAccount(provider, profile, done) {
  try {
    if (!pool || !databaseReady) throw new Error("Banco de dados não configurado.");
    const email = profile.emails?.[0]?.value || null;
    const name = String(profile.displayName || "Morador").replace(/[<>]/g, "").slice(0, 16) || "Morador";
    const result = await pool.query(
      `INSERT INTO players(provider, provider_id, email, name)
       VALUES($1,$2,$3,$4)
       ON CONFLICT(provider, provider_id) DO UPDATE
       SET email=COALESCE(EXCLUDED.email, players.email), name=EXCLUDED.name, updated_at=NOW()
       RETURNING id, email, name`,
      [provider, profile.id, email, name]
    );
    const account = result.rows[0];
    done(null, { id: account.id, email: account.email, name: account.name, provider });
  } catch (error) {
    done(error);
  }
}

const sessionSecret = process.env.SESSION_SECRET;
const sessionMiddleware = session({
  name: "brvida.sid",
  secret: sessionSecret || "development-only-change-this-secret",
  resave: false,
  saveUninitialized: false,
  store: pool ? new PgSession({ pool, createTableIfMissing: true, tableName: "user_sessions" }) : undefined,
  cookie: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 7 * 24 * 60 * 60 * 1000 }
});
app.use(sessionMiddleware);
app.use(passport.initialize());
app.use(passport.session());
io.engine.use(sessionMiddleware);
io.engine.use(passport.initialize());
io.engine.use(passport.session());

passport.serializeUser((user, done) => done(null, user));
passport.deserializeUser((user, done) => done(null, user));

const providers = { google: false, facebook: false };
const oauthCanRun = () => !!(pool && databaseReady && sessionSecret && BASE_URL);
function configureOAuth() {
  if (!oauthCanRun()) return;
  if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) {
    passport.use(new GoogleStrategy({
      clientID: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      callbackURL: BASE_URL + "/auth/google/callback"
    }, (_access, _refresh, profile, done) => findOrCreateAccount("google", profile, done)));
    providers.google = true;
    app.get("/auth/google", passport.authenticate("google", { scope: ["profile", "email"] }));
    app.get("/auth/google/callback", passport.authenticate("google", { failureRedirect: "/?login=error" }), (_req, res) => res.redirect("/"));
  }
  if (process.env.FACEBOOK_APP_ID && process.env.FACEBOOK_APP_SECRET) {
    passport.use(new FacebookStrategy({
      clientID: process.env.FACEBOOK_APP_ID,
      clientSecret: process.env.FACEBOOK_APP_SECRET,
      callbackURL: BASE_URL + "/auth/facebook/callback",
      profileFields: ["id", "displayName", "emails"]
    }, (_access, _refresh, profile, done) => findOrCreateAccount("facebook", profile, done)));
    providers.facebook = true;
    app.get("/auth/facebook", passport.authenticate("facebook", { scope: ["email"] }));
    app.get("/auth/facebook/callback", passport.authenticate("facebook", { failureRedirect: "/?login=error" }), (_req, res) => res.redirect("/"));
  }
}
app.get("/auth/config", (_req, res) => res.json({
  providers,
  requireAuth: Object.values(providers).some(Boolean)
}));
app.get("/auth/me", (req, res) => {
  const user = req.user;
  res.json({ authenticated: !!user, user: user ? { id: user.id, name: user.name, email: user.email, provider: user.provider } : null });
});
app.post("/auth/logout", (req, res, next) => {
  req.logout(error => {
    if (error) return next(error);
    req.session.destroy(() => res.clearCookie("brvida.sid").json({ ok: true }));
  });
});

const players = new Map();
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

io.on("connection", socket => {
  socket.on("join", async raw => {
    if (players.has(socket.id)) return;
    const account = socket.request.user;
    if (Object.values(providers).some(Boolean) && !account) {
      socket.emit("notice", "Entre com Google ou Facebook antes de acessar a cidade.");
      return;
    }
    try {
      let saved = null;
      const requestedName = String(raw?.name || "Visitante").replace(/[<>]/g, "").slice(0, 16) || "Visitante";
      const requestedGender = raw?.gender === "feminino" ? "feminino" : "masculino";
      if (account && pool) {
        const result = await pool.query("SELECT * FROM players WHERE id=$1", [account.id]);
        saved = result.rows[0] || null;
      } else if (pool && databaseReady && socket.request.sessionID) {
        const result = await pool.query(
          `INSERT INTO players(provider, provider_id, name, gender)
           VALUES('guest', $1, $2, $3)
           ON CONFLICT(provider, provider_id) DO UPDATE SET updated_at=NOW()
           RETURNING *`,
          [socket.request.sessionID, requestedName, requestedGender]
        );
        saved = result.rows[0] || null;
      }
      const name = saved?.name || account?.name || requestedName;
      const player = {
        id: socket.id, accountId: account?.id || saved?.id || null, name,
        x: saved ? Number(saved.x) : Math.random() * 8 - 4,
        z: saved ? Number(saved.z) : Math.random() * 8 - 4,
        rot: saved ? Number(saved.rot) : 0,
        gender: saved?.gender || requestedGender,
        color: ["#4da3ff", "#f0a34a", "#67cf91", "#bd8cff"][Math.floor(Math.random()*4)],
        money: saved ? saved.money : 500,
        job: saved ? saved.job : "Desempregado",
        vehicle: false, vehicleType: "car", lastSaveAt: 0, lastMoveAt: Date.now()
      };
      players.set(socket.id, player);
      if (account && !saved) await savePlayer(player);
      socket.emit("welcome", { self: player, players: [...players.values()] });
      socket.broadcast.emit("playerJoined", player);
    } catch (error) {
      console.error("Falha ao carregar perfil:", error);
      socket.emit("notice", "Não foi possível carregar seu personagem. Tente novamente.");
    }
  });

  socket.on("chatMessage", raw => {
    const p = players.get(socket.id);
    if (!p) return;
    const now = Date.now();
    if (p.lastChatAt && now - p.lastChatAt < 900) return;
    const message = String(raw || "").replace(/[<>]/g, "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 180);
    if (!message) return;
    p.lastChatAt = now;
    io.emit("chatMessage", { id: socket.id, name: p.name, text: message, at: now });
  });

  socket.on("move", data => {
    const p = players.get(socket.id);
    if (!p || !data) return;

    const nextX = Number(data.x);
    const nextZ = Number(data.z);
    const nextRot = Number(data.rot);
    if (!Number.isFinite(nextX) || !Number.isFinite(nextZ) || !Number.isFinite(nextRot)) return;

    // Validação simples de velocidade para reduzir teleporte e pacotes inválidos.
    const now = Date.now();
    const elapsed = clamp((now - (p.lastMoveAt || now)) / 1000, 0.05, 2);
    const maxSpeed = data.vehicle ? 30 : 14;
    const maxDistance = maxSpeed * elapsed + 4;
    const targetX = clamp(nextX, -570, 570);
    const targetZ = clamp(nextZ, -570, 570);
    if (Math.hypot(targetX - p.x, targetZ - p.z) > maxDistance) {
      socket.emit("moveCorrection", { x: p.x, z: p.z, rot: p.rot });
      return;
    }

    p.x = targetX;
    p.z = targetZ;
    p.rot = nextRot;
    p.vehicle = !!data.vehicle;
    p.vehicleType = ["car", "moto", "truck"].includes(data.vehicleType) ? data.vehicleType : "car";
    p.lastMoveAt = now;
    socket.broadcast.emit("playerMoved", p);
    if (now - p.lastSaveAt > 5000) {
      p.lastSaveAt = now;
      savePlayer(p).catch(error => console.error("Falha ao salvar posição:", error));
    }
  });

  socket.on("job", async job => {
    const p = players.get(socket.id);
    if (!p) return;
    const allowed = ["Entregador", "Motorista", "Mecânico", "Policial", "Médico"];
    if (!allowed.includes(job)) return;
    p.job = job;
    try { await savePlayer(p); } catch (error) { console.error("Falha ao salvar emprego:", error); }
    socket.emit("profile", {money:p.money, job:p.job});
    io.emit("notice", `${p.name} agora trabalha como ${job}.`);
  });

  socket.on("startJob", () => {
    const p = players.get(socket.id);
    if (!p) return;
    if (p.job === "Desempregado") { socket.emit("notice", "Escolha um emprego antes de iniciar um serviço."); return; }
    if (p.activeTask) { socket.emit("notice", "Você já tem um serviço em andamento."); return; }
    const destinations = [{x:260,z:130},{x:-260,z:260},{x:390,z:-260},{x:-390,z:-130},{x:130,z:390},{x:-130,z:-390},{x:0,z:520},{x:520,z:0}];
    const target = destinations[Math.floor(Math.random() * destinations.length)];
    p.activeTask = {...target, startedAt: Date.now()};
    socket.emit("taskStarted", {x:target.x,z:target.z});
  });

  socket.on("completeJob", async () => {
    const p = players.get(socket.id);
    if (!p || !p.activeTask) { socket.emit("notice", "Você não tem serviço ativo."); return; }
    const task = p.activeTask;
    if (Date.now() - task.startedAt < 8000) { socket.emit("notice", "Continue até o destino para concluir o serviço."); return; }
    if (Math.hypot(p.x - task.x, p.z - task.z) > 14) { socket.emit("notice", "Você ainda está longe do destino."); return; }
    p.activeTask = null;
    const reward = 150; p.money += reward;
    try { await savePlayer(p); } catch (error) { console.error("Falha ao salvar pagamento:", error); }
    socket.emit("taskCompleted", {money:p.money,reward});
    socket.emit("profile", {money:p.money,job:p.job});
  });

  socket.on("earn", async () => {
    const p = players.get(socket.id);
    if (!p) return;
    if (p.job === "Desempregado") {
      socket.emit("notice", "Escolha um emprego antes de trabalhar.");
      return;
    }
    const now = Date.now();
    if (p.lastEarnAt && now - p.lastEarnAt < 15000) {
      socket.emit("notice", "Aguarde para concluir outro serviço.");
      return;
    }
    p.lastEarnAt = now;
    p.money += 50;
    try { await savePlayer(p); } catch (error) { console.error("Falha ao salvar pagamento:", error); }
    socket.emit("profile", {money:p.money, job:p.job});
    socket.emit("notice", "Serviço concluído! Você recebeu R$ 50.");
  });

  socket.on("disconnect", () => {
    const p = players.get(socket.id);
    if (p) savePlayer(p).catch(error => console.error("Falha ao salvar saída:", error));
    players.delete(socket.id);
    io.emit("playerLeft", socket.id);
  });
});

initializeDatabase().then(() => {
  configureOAuth();
  server.listen(PORT, () => console.log(`Brasil Vida RP rodando na porta ${PORT}`));
}).catch(error => {
  console.error("Não foi possível inicializar o banco de dados:", error);
  process.exit(1);
});
