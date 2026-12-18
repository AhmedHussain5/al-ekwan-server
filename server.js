
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

const PORT = process.env.PORT || 3000;
const rooms = new Map();

app.get("/", (req, res) => {
  res.send("AL EKWAN Multiplayer Server is running!");
});

function makeRoomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code;

  do {
    code = "";
    for (let i = 0; i < 5; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
  } while (rooms.has(code));

  return code;
}

function roomInfo(roomCode) {
  const room = rooms.get(roomCode);
  if (!room) return null;

  return {
    code: roomCode,
    players: Array.from(room.players.values())
  };
}

function leaveRoom(socket) {
  const roomCode = socket.data.roomCode;
  if (!roomCode) return;

  const room = rooms.get(roomCode);

  if (room) {
    room.players.delete(socket.id);
    socket.leave(roomCode);

    if (room.players.size === 0) {
      rooms.delete(roomCode);
    } else {
      io.to(roomCode).emit("roomUpdated", roomInfo(roomCode));
    }
  }

  socket.data.roomCode = null;
}

io.on("connection", (socket) => {
  console.log("Player connected:", socket.id);

  socket.on("createRoom", (playerName, callback) => {
    leaveRoom(socket);

    const code = makeRoomCode();
    const name = String(playerName || "Player").slice(0, 20);

    const room = {
      players: new Map()
    };

    room.players.set(socket.id, {
      id: socket.id,
      name,
      ready: false
    });

    rooms.set(code, room);
    socket.join(code);
    socket.data.roomCode = code;

    if (typeof callback === "function") {
      callback({ success: true, room: roomInfo(code) });
    }
  });

  socket.on("joinRoom", (data, callback) => {
    leaveRoom(socket);

    const code = String(data?.code || "").trim().toUpperCase();
    const name = String(data?.playerName || "Player").slice(0, 20);
    const room = rooms.get(code);

    if (!room) {
      if (typeof callback === "function") {
        callback({ success: false, message: "Room not found" });
      }
      return;
    }

    if (room.players.size >= 4) {
      if (typeof callback === "function") {
        callback({ success: false, message: "Room is full" });
      }
      return;
    }

    room.players.set(socket.id, {
      id: socket.id,
      name,
      ready: false
    });

    socket.join(code);
    socket.data.roomCode = code;

    io.to(code).emit("roomUpdated", roomInfo(code));

    if (typeof callback === "function") {
      callback({ success: true, room: roomInfo(code) });
    }
  });

  socket.on("setReady", (ready) => {
    const code = socket.data.roomCode;
    const room = rooms.get(code);
    if (!room) return;

    const player = room.players.get(socket.id);
    if (!player) return;

    player.ready = Boolean(ready);
    io.to(code).emit("roomUpdated", roomInfo(code));
  });

  socket.on("leaveRoom", () => {
    leaveRoom(socket);
  });

  socket.on("disconnect", () => {
    leaveRoom(socket);
    console.log("Player disconnected:", socket.id);
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`AL EKWAN server running on port ${PORT}`);
});
