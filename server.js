const http = require('http');
const WebSocket = require('ws');

const PORT = process.env.PORT || 10000;
const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Gece Trafigi MP OK');
});
const wss = new WebSocket.Server({ server });

const rooms = new Map();
const usedCodes = new Set();
const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function genCode() {
  for (let attempt = 0; attempt < 2000; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) code += CHARS[(Math.random() * CHARS.length) | 0];
    if (!usedCodes.has(code)) {
      usedCodes.add(code);
      return code;
    }
  }
  const fallback = String(Date.now()).slice(-4);
  usedCodes.add(fallback);
  return fallback;
}

function send(ws, obj) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}

function broadcastLobby(room) {
  const players = room.players.map((p, idx) => ({
    slot: idx,
    car: p.car,
    ready: p.ready,
    isHost: idx === 0
  }));
  const payload = {
    type: 'lobby',
    code: room.code,
    distance: room.distance,
    started: room.started,
    players
  };
  room.players.forEach((p, idx) => send(p.ws, { ...payload, youSlot: idx }));
}

function cleanupRoom(room) {
  if (!room) return;
  if (room.players.length === 0) {
    rooms.delete(room.code);
    usedCodes.delete(room.code);
  }
}

wss.on('connection', (ws) => {
  let currentRoom = null;
  let slot = -1;

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    if (msg.type === 'create_room') {
      if (currentRoom) return;
      const code = genCode();
      const car = Number.isInteger(msg.car) ? msg.car : 0;
      const dist = [500, 1000, 1500, 2000, 2500, 3000].includes(msg.distance) ? msg.distance : 1500;
      const room = {
        code,
        distance: dist,
        started: false,
        players: [{ ws, car, ready: false }]
      };
      rooms.set(code, room);
      currentRoom = room;
      slot = 0;
      send(ws, { type: 'room_created', code, distance: dist, youSlot: 0 });
      broadcastLobby(room);
      return;
    }

    if (msg.type === 'join_room') {
      if (currentRoom) return;
      const code = String(msg.code || '').trim().toUpperCase();
      const room = rooms.get(code);
      if (!room) return send(ws, { type: 'error', message: 'Bu kodla aktif oda bulunamadı.' });
      if (room.started) return send(ws, { type: 'error', message: 'Bu odada yarış zaten başladı.' });
      if (room.players.length >= 2) return send(ws, { type: 'error', message: 'Oda dolu (sadece 2 kişilik).' });

      const car = Number.isInteger(msg.car) ? msg.car : 0;
      room.players.push({ ws, car, ready: false });
      currentRoom = room;
      slot = 1;
      broadcastLobby(room);
      return;
    }

    if (!currentRoom) return;
    const me = currentRoom.players[slot];
    if (!me) return;

    if (msg.type === 'set_car') {
      me.car = Math.max(0, Math.min(10, Number(msg.car) || 0));
      me.ready = false;
      broadcastLobby(currentRoom);
    } else if (msg.type === 'set_distance') {
      if (slot !== 0) return send(ws, { type: 'error', message: 'Mesafeyi sadece oda kurucusu değiştirebilir.' });
      const d = Number(msg.distance);
      if (![500, 1000, 1500, 2000, 2500, 3000].includes(d)) return;
      currentRoom.distance = d;
      currentRoom.players.forEach(p => { p.ready = false; });
      broadcastLobby(currentRoom);
    } else if (msg.type === 'set_ready') {
      me.ready = Boolean(msg.ready);
      broadcastLobby(currentRoom);
      if (
        currentRoom.players.length === 2 &&
        currentRoom.players.every(p => p.ready) &&
        !currentRoom.started
      ) {
        currentRoom.started = true;
        currentRoom.players.forEach((p, idx) => {
          const opp = currentRoom.players[idx === 0 ? 1 : 0];
          send(p.ws, {
            type: 'race_start',
            distance: currentRoom.distance,
            myCar: p.car,
            peerCar: opp.car,
            startLane: idx === 0 ? 0 : 2
          });
        });
      }
    } else if (msg.type === 'state') {
      const opp = currentRoom.players[slot === 0 ? 1 : 0];
      if (opp) {
        send(opp.ws, {
          type: 'state',
          car: me.car,
          x: Number(msg.x) || 0,
          z: Number(msg.z) || 0,
          wheel: Number(msg.wheel) || 0
        });
      }
    } else if (msg.type === 'finish') {
      const opp = currentRoom.players[slot === 0 ? 1 : 0];
      if (opp) send(opp.ws, { type: 'peer_finish', dist: Number(msg.dist) || 0 });
    } else if (msg.type === 'leave_room') {
      leave();
    }
  });

  function leave() {
    if (!currentRoom) return;
    const room = currentRoom;
    room.players = room.players.filter(p => p.ws !== ws);
    currentRoom = null;
    slot = -1;
    room.started = false;
    room.players.forEach(p => {
      p.ready = false;
      send(p.ws, { type: 'peer_left' });
    });
    broadcastLobby(room);
    cleanupRoom(room);
  }

  ws.on('close', leave);
  ws.on('error', leave);
});

server.listen(PORT, () => console.log('MP server running on ' + PORT));
