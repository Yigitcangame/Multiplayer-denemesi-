const http = require('http');
const fs = require('fs');
const path = require('path');
const WebSocket = require('ws');

const PORT = process.env.PORT || 10000;
const DB_FILE = path.join(__dirname, 'users-db.json');

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Gece Trafigi MP OK');
});
const wss = new WebSocket.Server({ server });

const rooms = new Map();
const usedCodes = new Set();
const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

let users = {};
try {
  if (fs.existsSync(DB_FILE)) {
    users = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) || {};
  }
} catch {}
function saveUsers() {
  try { fs.writeFileSync(DB_FILE, JSON.stringify(users, null, 2)); } catch {}
}

const socketsByPerson = new Map();
const socketPerson = new WeakMap();

function genCode(len = 4) {
  for (let attempt = 0; attempt < 2000; attempt++) {
    let code = '';
    for (let i = 0; i < len; i++) code += CHARS[(Math.random() * CHARS.length) | 0];
    if (len !== 4 || !usedCodes.has(code)) {
      if (len === 4) usedCodes.add(code);
      return code;
    }
  }
  const fallback = String(Date.now()).slice(-len);
  if (len === 4) usedCodes.add(fallback);
  return fallback;
}

function send(ws, obj) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}

function publicProfile(personCode) {
  const u = users[personCode];
  if (!u) return null;
  return {
    code: personCode,
    nick: u.nick || ('Surucu' + personCode.slice(0, 4)),
    money: Number(u.money || 0),
    cars: Array.isArray(u.cars) && u.cars.length ? u.cars : [0],
    lv: Number(u.lv || 1),
    best: Number(u.best || 0),
    online: socketsByPerson.has(personCode)
  };
}

function syncFriends(personCode) {
  const u = users[personCode];
  const ws = socketsByPerson.get(personCode);
  if (!u || !ws) return;
  const friends = (u.friends || []).map(c => publicProfile(c)).filter(Boolean);
  send(ws, { type: 'friends_sync', friends });
}

function broadcastLobby(room) {
  const players = room.players.map((p, idx) => ({
    slot: idx,
    personCode: p.personCode || '',
    nick: p.nick || (p.personCode ? 'Surucu' + p.personCode.slice(0, 4) : 'Oyuncu ' + (idx + 1)),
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

    // --- Kişi / Person Code / Arkadaş / Transfer ---
    if (msg.type === 'register_person') {
      const code = String(msg.personCode || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      if (code.length !== 8) return;
      const existing = users[code] || {
        nick: 'Surucu' + code.slice(0, 4),
        money: 0,
        cars: [0],
        lv: 1,
        best: 0,
        friends: [],
        pendingMoney: 0,
        pendingInvites: []
      };
      const reqNick = String(msg.nick || '').trim();
      if (reqNick.length >= 4 && reqNick.length <= 16) {
        const norm = reqNick.toLocaleUpperCase('tr');
        const taken = Object.entries(users).some(([k, v]) => k !== code && (v.nick || '').toLocaleUpperCase('tr') === norm);
        if (!taken) existing.nick = reqNick;
      } else if (!existing.nick) {
        existing.nick = 'Surucu' + code.slice(0, 4);
      }
      if (msg.profile && typeof msg.profile === 'object') {
        if (typeof msg.profile.money === 'number') existing.money = Math.max(existing.money || 0, msg.profile.money);
        if (Array.isArray(msg.profile.cars) && msg.profile.cars.length) existing.cars = msg.profile.cars;
        if (typeof msg.profile.lv === 'number') existing.lv = Math.max(existing.lv || 1, msg.profile.lv);
        if (typeof msg.profile.best === 'number') existing.best = Math.max(existing.best || 0, msg.profile.best);
      }
      users[code] = existing;
      socketsByPerson.set(code, ws);
      socketPerson.set(ws, code);

      if (existing.pendingMoney > 0) {
        const amt = existing.pendingMoney;
        existing.pendingMoney = 0;
        existing.money = Number(existing.money || 0) + amt;
        send(ws, { type: 'money_received', amount: amt, newMoney: existing.money });
      }
      if (Array.isArray(existing.pendingInvites) && existing.pendingInvites.length) {
        const list = [...existing.pendingInvites];
        existing.pendingInvites = [];
        for (const inv of list) send(ws, { type: 'race_invite_received', ...inv });
      }
      saveUsers();
      send(ws, { type: 'person_ok', code, nick: existing.nick, money: existing.money });
      syncFriends(code);
      for (const fc of existing.friends || []) syncFriends(fc);
      return;
    }

    if (msg.type === 'set_name') {
      const code = socketPerson.get(ws);
      if (!code || !users[code]) return;
      const name = String(msg.name || '').trim();
      if (name.length < 4 || name.length > 16) {
        return send(ws, { type: 'name_err', message: 'Geçersiz isim' });
      }
      const norm = name.toLocaleUpperCase('tr');
      const taken = Object.entries(users).some(([k, v]) => k !== code && (v.nick || '').toLocaleUpperCase('tr') === norm);
      if (taken) {
        return send(ws, { type: 'name_err', message: 'Bu isim kullanılıyor' });
      }
      users[code].nick = name;
      saveUsers();
      send(ws, { type: 'person_ok', code, nick: name, money: users[code].money });
      for (const fc of users[code].friends || []) syncFriends(fc);
      return;
    }

    if (msg.type === 'add_friend_by_code') {
      const myCode = socketPerson.get(ws);
      if (!myCode || !users[myCode]) return;
      const target = String(msg.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      if (target.length !== 8 || target === myCode) {
        return send(ws, { type: 'friend_err', message: 'Geçersiz kod' });
      }
      if (!users[target]) {
        return send(ws, { type: 'friend_err', message: 'Oyuncu bulunamadı' });
      }
      users[myCode].friends = Array.from(new Set([...(users[myCode].friends || []), target]));
      users[target].friends = Array.from(new Set([...(users[target].friends || []), myCode]));
      saveUsers();
      syncFriends(myCode);
      syncFriends(target);
      return;
    }

    if (msg.type === 'request_profile') {
      const target = String(msg.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      const prof = publicProfile(target);
      if (prof) send(ws, { type: 'profile_data', personCode: target, profile: prof });
      return;
    }

    if (msg.type === 'transfer_money') {
      const myCode = socketPerson.get(ws);
      if (!myCode || !users[myCode]) return;
      const toCode = String(msg.toCode || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      const amount = Math.floor(Number(msg.amount || 0));
      const sender = users[myCode];
      const receiver = users[toCode];
      if (!receiver || amount <= 0 || toCode === myCode) {
        return send(ws, { type: 'transfer_err', message: 'Geçersiz transfer' });
      }
      if (Number(sender.money || 0) < amount) {
        return send(ws, { type: 'transfer_err', message: 'Yetersiz bakiye' });
      }
      sender.money = Number(sender.money || 0) - amount;
      const targetWs = socketsByPerson.get(toCode);
      if (targetWs && targetWs.readyState === WebSocket.OPEN) {
        receiver.money = Number(receiver.money || 0) + amount;
        send(targetWs, { type: 'money_received', fromCode: myCode, fromNick: sender.nick, amount, newMoney: receiver.money });
      } else {
        receiver.pendingMoney = Number(receiver.pendingMoney || 0) + amount;
      }
      saveUsers();
      send(ws, { type: 'transfer_ok', toCode, amount, newMoney: sender.money });
      syncFriends(myCode);
      syncFriends(toCode);
      return;
    }

    if (msg.type === 'race_invite') {
      const myCode = socketPerson.get(ws);
      if (!myCode || !users[myCode]) return;
      const toCode = String(msg.toCode || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      const sender = users[myCode];
      const receiver = users[toCode];
      if (!receiver) return;
      const payload = { fromCode: myCode, fromNick: sender.nick || myCode };
      const targetWs = socketsByPerson.get(toCode);
      if (targetWs && targetWs.readyState === WebSocket.OPEN) {
        send(targetWs, { type: 'race_invite_received', ...payload });
      } else {
        receiver.pendingInvites = receiver.pendingInvites || [];
        receiver.pendingInvites.push(payload);
        saveUsers();
      }
      send(ws, { type: 'race_invite_sent', toCode });
      return;
    }

    // --- Mevcut Oda / Yarış Mantığı ---
    if (msg.type === 'create_room') {
      if (currentRoom) return;
      const code = genCode(4);
      const car = Number.isInteger(msg.car) ? msg.car : 0;
      const dist = [500, 1000, 1500, 2000, 2500, 3000].includes(msg.distance) ? msg.distance : 1500;
      const pCode = socketPerson.get(ws) || '';
      const nick = (pCode && users[pCode]?.nick) || '';
      const room = {
        code,
        distance: dist,
        started: false,
        players: [{ ws, personCode: pCode, nick, car, ready: false }]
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
      const pCode = socketPerson.get(ws) || '';
      const nick = (pCode && users[pCode]?.nick) || '';
      room.players.push({ ws, personCode: pCode, nick, car, ready: false });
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
    const pCode = socketPerson.get(ws);
    if (pCode && socketsByPerson.get(pCode) === ws) {
      socketsByPerson.delete(pCode);
      for (const fc of users[pCode]?.friends || []) syncFriends(fc);
    }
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
