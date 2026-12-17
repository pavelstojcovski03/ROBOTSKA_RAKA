// Sluzi gi datotekite na http://localhost:3000 i prenesuva WebSocket poraki.
// Komandi: {"cmd":"setJoints","q":[0,40,50,0,0]}
//          {"cmd":"moveTo","target":{"x":0.2,"y":0,"z":0.3,"roll":0,"pitch":0,"yaw":0}}
const http = require("http");
const fs = require("fs");
const path = require("path");
const { WebSocketServer, WebSocket } = require("ws");

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || "localhost";
const ROOT = __dirname;
const PUBLIC = ["index.html", "css", "js", "stl"];
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".stl": "model/stl",
};

const server = http.createServer((req, res) => {
  let name;
  try {
    name = decodeURIComponent(req.url.split("?")[0]);
  } catch (_) {
    res.writeHead(400).end("Bad request");
    return;
  }
  const file = path.join(ROOT, name === "/" ? "index.html" : name);
  const top = path.relative(ROOT, file).split(path.sep)[0];
  if (!PUBLIC.includes(top)) {
    res.writeHead(404).end("Not found");
    return;
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404).end("Not found");
      return;
    }
    res.writeHead(200, {
      "Content-Type": TYPES[path.extname(file).toLowerCase()] || "application/octet-stream",
      "Cache-Control": "no-cache",
    });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server });
wss.on("error", () => {}); // greskite se obraboteni kaj server.on("error")
wss.on("connection", (client) => {
  client.on("error", () => {});
  client.on("message", (data) => {
    const text = data.toString();
    try {
      JSON.parse(text);
    } catch (_) {
      return;
    }
    // porakata odi do site drugi povrzani klienti
    wss.clients.forEach((c) => {
      if (c !== client && c.readyState === WebSocket.OPEN) c.send(text);
    });
  });
});

server.on("error", (err) => {
  console.error(
    err.code === "EADDRINUSE" ? `Port ${PORT} e zafaten. Zatvori go drugiot server.` : err.message,
  );
  process.exit(1);
});
server.listen(PORT, HOST, () => console.log(`Otvori: http://localhost:${PORT}`));
