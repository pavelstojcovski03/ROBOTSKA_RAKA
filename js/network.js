// ============================================================
//  network.js - надворешна контрола преку WebSocket (server.js)
//  Прима: {"cmd":"setJoints","q":[0,40,-90,0,0]}
//         {"cmd":"moveTo","target":{"x":-0.15,"y":0,"z":0.2}}
//  Праќа: {"type":"state","q":[...],"pose":{...}} при секоја промена
// ============================================================

let sock = null,
  sendTimer = 0;

// Најмногу 10 пораки во секунда
function sendState() {
  if (!sock || sock.readyState !== WebSocket.OPEN || sendTimer) return;
  sendTimer = setTimeout(() => {
    sendTimer = 0;
    if (sock.readyState === WebSocket.OPEN)
      sock.send(JSON.stringify({ type: "state", q, grip, pose: endPose(q) }));
  }, 100);
}
bus.addEventListener("pose", sendState);

function onCommand(c) {
  if (c.cmd === "setJoints" && Array.isArray(c.q)) {
    moveJoints(cfg.joints.map((_, i) => (isFinite(c.q[i]) ? +c.q[i] : q[i])));
  } else if (c.cmd === "moveTo" && c.target) {
    setTarget(["x", "y", "z", "roll", "pitch", "yaw"].map((k, i) => (isFinite(c.target[k]) ? +c.target[k] : target[i])));
    solveTarget();
  }
}

$("wsu").value = location.port === "3000" ? "ws://" + location.host : "ws://localhost:3000";
$("wsc").onclick = () => {
  if (sock) sock.close();
  try {
    sock = new WebSocket($("wsu").value);
  } catch (_) {
    $("wss").textContent = "погрешна адреса";
    return;
  }
  const mine = sock,
    say = (text) => mine === sock && ($("wss").textContent = text);
  sock.onopen = () => {
    say("поврзано");
    sendState();
  };
  sock.onclose = () => say("исклучено");
  sock.onerror = () => say("грешка (дали работи server.js?)");
  sock.onmessage = (m) => {
    try {
      onCommand(JSON.parse(m.data));
    } catch (_) {
      // порака што не е JSON се игнорира
    }
  };
};
