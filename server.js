const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, "public")));
app.get("/health", (_req, res) => res.status(200).json({ ok: true, game: "Brasil Vida RP" }));

const players = new Map();
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

io.on("connection", socket => {
  socket.on("join", raw => {
    if (players.has(socket.id)) return;
    const name = String(raw?.name || "Visitante").replace(/[<>]/g, "").slice(0, 16) || "Visitante";
    const player = {
      id: socket.id, name, x: Math.random() * 8 - 4, z: Math.random() * 8 - 4,
      rot: 0, color: ["#4da3ff", "#f0a34a", "#67cf91", "#bd8cff"][Math.floor(Math.random()*4)],
      money: 500, job: "Desempregado", vehicle: false
    };
    players.set(socket.id, player);
    socket.emit("welcome", { self: player, players: [...players.values()] });
    socket.broadcast.emit("playerJoined", player);
  });

  socket.on("move", data => {
    const p = players.get(socket.id);
    if (!p || !data) return;
    p.x = clamp(Number(data.x) || 0, -570, 570);
    p.z = clamp(Number(data.z) || 0, -570, 570);
    p.rot = Number(data.rot) || 0;
    p.vehicle = !!data.vehicle;
    socket.broadcast.emit("playerMoved", p);
  });

  socket.on("job", job => {
    const p = players.get(socket.id);
    if (!p) return;
    const allowed = ["Entregador", "Motorista", "Mecânico", "Policial", "Médico"];
    if (!allowed.includes(job)) return;
    p.job = job;
    socket.emit("profile", {money:p.money, job:p.job});
    io.emit("notice", `${p.name} agora trabalha como ${job}.`);
  });

  socket.on("startJob", () => {\n    const p = players.get(socket.id);\n    if (!p) return;\n    if (p.job === "Desempregado") { socket.emit("notice", "Escolha um emprego antes de iniciar um serviço."); return; }\n    if (p.activeTask) { socket.emit("notice", "Você já tem um serviço em andamento."); return; }\n    const destinations = [{x:260,z:130},{x:-260,z:260},{x:390,z:-260},{x:-390,z:-130},{x:130,z:390},{x:-130,z:-390},{x:0,z:520},{x:520,z:0}];\n    const target = destinations[Math.floor(Math.random() * destinations.length)];\n    p.activeTask = {...target, startedAt: Date.now()};\n    socket.emit("taskStarted", {x:target.x,z:target.z});\n  });\n\n  socket.on("completeJob", () => {\n    const p = players.get(socket.id);\n    if (!p || !p.activeTask) { socket.emit("notice", "Você não tem serviço ativo."); return; }\n    const task = p.activeTask;\n    if (Date.now() - task.startedAt < 8000) { socket.emit("notice", "Continue até o destino para concluir o serviço."); return; }\n    if (Math.hypot(p.x - task.x, p.z - task.z) > 14) { socket.emit("notice", "Você ainda está longe do destino."); return; }\n    p.activeTask = null;\n    const reward = 150; p.money += reward;\n    socket.emit("taskCompleted", {money:p.money,reward});\n    socket.emit("profile", {money:p.money,job:p.job});\n  });\n\n  socket.on("earn", () => {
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
    socket.emit("profile", {money:p.money, job:p.job});
    socket.emit("notice", "Serviço concluído! Você recebeu R$ 50.");
  });

  socket.on("disconnect", () => {
    players.delete(socket.id);
    io.emit("playerLeft", socket.id);
  });
});

server.listen(PORT, () => console.log(`Brasil Vida RP rodando na porta ${PORT}`));
