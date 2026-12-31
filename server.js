const http = require("http");
const WebSocket = require("ws");

const PORT = process.env.PORT || 3000;
const server = http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/plain" });
  res.end("OK");
});

const wss = new WebSocket.Server({ server });
const rooms = new Map();

function send(ws, data) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data));
}

wss.on("connection", (ws) => {
  ws.room = null;
  ws.id = Math.random().toString(36).slice(2, 8);

  ws.on("message", (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    if (msg.type === "join") {
      const code = String(msg.room || "").trim().toUpperCase().slice(0, 8);
      if (!code) return;

      if (!rooms.has(code)) rooms.set(code, new Set());
      const room = rooms.get(code);
      if (room.size >= 2) {
        send(ws, { type: "error", message: "Oda dolu (en fazla 2 kişi)." });
        return;
      }

      ws.room = code;
      room.add(ws);

      const peers = [...room].filter((p) => p !== ws).map((p) => p.id);
      send(ws, { type: "joined", id: ws.id, room: code, peers });

      for (const peer of room) {
        if (peer !== ws) send(peer, { type: "peer_join", id: ws.id, car: msg.car || 0 });
      }
    }

    if (msg.type === "state" && ws.room) {
      const room = rooms.get(ws.room);
      if (!room) return;
      for (const peer of room) {
        if (peer !== ws) {
          send(peer, {
            type: "state",
            id: ws.id,
            car: msg.car,
            x: msg.x,
            z: msg.z,
            v: msg.v,
            wheel: msg.wheel
          });
        }
      }
    }
  });

  ws.on("close", () => {
    if (!ws.room) return;
    const room = rooms.get(ws.room);
    if (!room) return;
    room.delete(ws);
    for (const peer of room) send(peer, { type: "peer_leave", id: ws.id });
    if (room.size === 0) rooms.delete(ws.room);
  });
});

server.listen(PORT, () => console.log("MP server running on", PORT));
