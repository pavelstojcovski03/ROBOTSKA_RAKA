// ============================================================
//  main.js - почеток на програмата
// ============================================================

// Го гради роботот од конфигурацијата и ги вчитува STL деловите
async function start() {
  motion = null;
  dropWorkspace();
  $("ws").checked = $("pts").checked = false;
  buildRobot();
  buildPanel();
  refresh();
  targetFromPose();
  showConfig();
  const { ok, total } = await loadParts();
  $("stls").textContent =
    ok === total
      ? `Вчитани сите ${total} STL делови од папката stl/.`
      : `Вчитани ${ok}/${total}. Отвори преку Live Server или избери ги датотеките рачно.`;
}

// Се извршува во секој кадар (околу 60 пати во секунда)
function loop(now) {
  stepMotion(now);
  ctl.update();
  ren.render(scene, cam);
  requestAnimationFrame(loop);
}

modeChanged();
resize();
start();
requestAnimationFrame(loop);
