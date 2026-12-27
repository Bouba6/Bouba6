// Interface for the game. Rules and the bot live in engine.js.
const $ = id => document.getElementById(id);
const NS = "http://www.w3.org/2000/svg";
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const X = c => 68 + c * 100, Y = r => 645 - r * 100, AIM_Y = 38; // board coordinates
const NAME = [, "Orange", "Black"];
const wait = ms => new Promise(r => setTimeout(r, ms));
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem("c4." + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem("c4." + k, JSON.stringify(v)); } catch {} },
};

let mode = store.get("mode", "medium");
if (!["easy", "medium", "hard", "friend"].includes(mode)) mode = "medium";
let sound = store.get("sound", true);
let board, turn, over, busy, game = 0, starter = 1;
let hovered = -1, aimed = 3, dropping = false, tokens = [];

// ----- drawing -----
const el = (tag, at, parent) => {
  const e = document.createElementNS(NS, tag);
  for (const k in at) e.setAttribute(k, at[k]);
  parent.append(e); return e;
};
for (let c = 0; c < 7; c++) {
  for (let r = 0; r < 6; r++) {
    const at = { cx: X(c), cy: Y(r) };
    el("circle", { ...at, r: 41, fill: "url(#well)" }, $("wells"));
    el("circle", { ...at, r: 39, fill: "#000" }, $("cut"));
    el("circle", { ...at, r: 39.5 }, $("rims"));
  }
  el("rect", { x: X(c) - 50, y: 86, width: 100, height: 618 }, $("bands"));
  const b = document.createElement("button");
  const point = on => { hovered = on ? c : -1; showHover(); };
  b.onclick = () => human(c);
  b.onpointerenter = e => { if (e.pointerType !== "touch") point(true); };
  b.onfocus = () => { if (b.matches(":focus-visible")) point(true); };
  b.onpointerleave = b.onblur = () => point(false);
  $("cols").append(b);
}
// The token waiting above the board, the lit column and the landing spot
function showHover() {
  const open = !busy && !over && hovered >= 0 && C4.canPlay(board, hovered);
  if (open) aimed = hovered;
  $("aim").style.transform = `translate(${X(aimed)}px, ${AIM_Y}px)`;
  $("aim").classList.toggle("off", over || dropping);
  $("aimToken").setAttribute("href", `#token${turn}`);
  [...$("bands").children].forEach((b, c) => b.classList.toggle("on", open && c === hovered));
  $("ghost").classList.toggle("on", open);
  if (open) $("ghost").setAttribute("transform", `translate(${X(hovered)} ${Y(board.heights[hovered])})`);
}
function showTurn() {
  document.body.dataset.turn = over ? "" : turn;
  for (const p of [1, 2]) {
    $("p" + p).classList.toggle("on", !over && turn === p);
    $("p" + p).classList.remove("won");
  }
}
function labels() {
  [...$("cols").children].forEach((b, c) => {
    const n = board.heights[c];
    b.setAttribute("aria-label", `Column ${c + 1}, ${n === 6 ? "full" : n + " of 6 discs"}`);
    b.setAttribute("aria-disabled", String(busy || over || n === 6));
  });
}
function refresh() { labels(); showTurn(); showHover(); }
function replay(node, name) { node.classList.remove(name); void node.getBoundingClientRect(); node.classList.add(name); }
function say(text, kind = "") {
  $("status").textContent = text; $("status").className = kind; replay($("status"), "swap");
}
function showScore() {
  const s = store.get("score." + mode, [0, 0]);
  $("s1").textContent = s[0]; $("s2").textContent = s[1];
  $("n1").textContent = mode === "friend" ? NAME[1] : "You";
  $("n2").textContent = mode === "friend" ? NAME[2] : "Gaïndé";
}
async function drop(c, p) {
  const id = game, r = board.heights[c], i = C4.play(board, c, p);
  const spot = el("g", { transform: `translate(${X(c)} ${Y(r)})` }, $("discs").children[c]);
  const g = tokens[i] = el("g", { class: "token" }, spot);
  el("use", { href: `#token${p}` }, g);
  aimed = c; dropping = true; showHover();
  const land = () => { if (id === game) tone(150 + r * 22, .09, "triangle", .22); };
  if (!calm.matches) {
    const h = Y(r) - AIM_Y, fall = 150 + 300 * Math.sqrt(h / 602), hop = Math.min(26, h * .055);
    const total = fall + 190, at = fall / total;
    setTimeout(() => {
      land();
      $("board").animate([{ transform: "none" }, { transform: "translateY(3px)" }, { transform: "none" }], 150);
    }, fall);
    const anim = g.animate([
      { transform: `translateY(${-h}px)`, easing: "cubic-bezier(.45,0,.9,.55)" },
      { transform: "translateY(0px)", offset: at, easing: "ease-out" },
      { transform: `translateY(${-hop}px)`, offset: (at + 1) / 2, easing: "ease-in" },
      { transform: "translateY(0px)" }], total);
    // Never let a paused animation (background tab) block the game.
    await Promise.race([anim.finished.catch(() => {}), wait(total + 150)]);
    anim.finish();
  } else land();
  if (id === game) dropping = false;
  return i;
}
// Empty the board: columns slide out of the bottom, one after the other
function clearBoard() {
  const old = [...$("discs").children];
  $("leaving").replaceChildren(...old);
  $("discs").replaceChildren(); $("discs").classList.remove("won");
  for (let c = 0; c < 7; c++) el("g", {}, $("discs"));
  $("glow").replaceChildren(); tokens = []; confetti.length = 0;
  const done = () => old.forEach(g => g.remove());
  if (calm.matches) return done();
  old.forEach((g, c) => g.animate([{ transform: "none" }, { transform: "translateY(660px)" }],
    { duration: 380, delay: c * 28, easing: "cubic-bezier(.5,0,.9,.5)", fill: "both" }));
  setTimeout(done, 620);
}

// ----- game flow -----
function newGame(nextStarter = 1) {
  game++; board = C4.create(); over = false; starter = nextStarter; turn = starter; busy = false;
  dropping = false; aimed = 3;
  clearBoard();
  $("new").textContent = "New game"; $("new").classList.remove("again");
  [...$("modes").children].forEach((b, i) => {
    b.setAttribute("aria-pressed", String(b.dataset.m === mode));
    if (b.dataset.m === mode) $("modes").style.setProperty("--i", i);
  });
  showScore();
  if (mode === "friend") say(`${NAME[turn]} starts.`);
  else if (turn === 1) say("You start.");
  else { say("Gaïndé starts."); lionMove(700); }
  refresh();
}
async function human(c) {
  if (busy || over || !C4.canPlay(board, c)) return;
  const id = game; busy = true; labels();
  const i = await drop(c, turn);
  if (id !== game || finish(i)) return;
  turn = 3 - turn;
  if (mode === "friend") { busy = false; say(`${NAME[turn]} to play.`); refresh(); }
  else lionMove(350);
}
async function lionMove(pause) {
  const id = game; busy = true; refresh();
  if (board.count) say("Gaïndé is thinking", "thinking");
  await wait(pause);
  if (id !== game) return;
  aimed = C4.choose(board, 2, mode); showHover(); // glide over the chosen column first
  await wait(calm.matches ? 0 : 220);
  if (id !== game) return;
  const i = await drop(aimed, 2);
  if (id !== game || finish(i)) return;
  turn = 1; busy = false; say("Your turn."); refresh();
}
function finish(i) {
  const won = C4.wins(board, i);
  if (!won && board.count < 42) return false;
  over = true; busy = false; refresh();
  $("new").textContent = "Play again"; $("new").classList.add("again");
  if (!won) { say("It's a draw.", "end"); tune([330, 330, 262]); return true; }
  $("discs").classList.add("won"); $("glow").setAttribute("class", "p" + turn);
  C4.winningCells(board).sort((a, b) => a - b).forEach((k, n) => {
    tokens[k].classList.add("winner");
    const at = { cx: X(Math.floor(k / 6)), cy: Y(k % 6), style: `--at:${n * .09}s` };
    el("circle", { ...at, r: 40, class: "halo" }, $("glow"));
    el("circle", { ...at, r: 27, class: "ring" }, $("glow"));
  });
  const s = store.get("score." + mode, [0, 0]); s[turn - 1]++;
  store.set("score." + mode, s); showScore();
  document.body.dataset.turn = turn; // keep the highlight on the winner
  $("p" + turn).classList.add("won"); replay($("s" + turn), "up");
  say(mode === "friend" ? `${NAME[turn]} wins!` : turn === 1 ? "You win. Well played!" : "Gaïndé wins. Rematch?", "end");
  if (mode === "friend" || turn === 1) { tune([392, 494, 587, 784]); celebrate(); }
  else tune([294, 262, 220, 165]);
  return true;
}

// ----- sound -----
let audio;
function tone(f, len, type = "sine", vol = .15, when = 0) {
  if (!sound) return;
  try {
    audio ??= new AudioContext(); if (audio.state === "suspended") audio.resume();
    const t = audio.currentTime + when, o = audio.createOscillator(), g = audio.createGain();
    o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + len);
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + len);
  } catch {}
}
const tune = notes => notes.forEach((f, i) => tone(f, .28, "triangle", .18, i * .13));

// ----- celebration: a short burst of small tokens from the board -----
const confetti = [], canvas = $("confetti"), pen = canvas.getContext("2d");
function celebrate() {
  if (calm.matches) return;
  const idle = !confetti.length, box = $("board").getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr; pen.scale(dpr, dpr);
  for (let i = 0; i < 70; i++) confetti.push({
    x: box.left + box.width * (.2 + .6 * Math.random()), y: box.top + box.height * .3,
    vx: (Math.random() - .5) * 13, vy: -5 - Math.random() * 10, r: 3.5 + Math.random() * 5,
    fill: ["#ff7900", "#ffaa55", "#202020", "#ffd2a3"][i % 4] });
  if (idle) requestAnimationFrame(frame);
}
function frame() {
  pen.clearRect(0, 0, canvas.width, canvas.height);
  for (let i = confetti.length; i--;) {
    const p = confetti[i]; p.x += p.vx; p.y += p.vy; p.vy += .38; p.vx *= .985;
    if (p.y > innerHeight + 20) { confetti.splice(i, 1); continue; }
    pen.fillStyle = p.fill; pen.beginPath(); pen.arc(p.x, p.y, p.r, 0, 7); pen.fill();
  }
  if (confetti.length) requestAnimationFrame(frame);
}

// Rotating or resizing mid-celebration would distort it, so end it there
addEventListener("resize", () => { confetti.length = 0; pen.clearRect(0, 0, canvas.width, canvas.height); });

// ----- controls -----
$("modes").onclick = e => {
  const m = e.target.closest("button")?.dataset.m; if (!m) return;
  mode = m; store.set("mode", m); newGame();
};
$("new").onclick = () => newGame(over ? 3 - starter : starter);
const showSound = () => $("sound").setAttribute("aria-pressed", String(sound));
$("sound").onclick = () => { sound = !sound; store.set("sound", sound); showSound(); tone(520, .12); };
addEventListener("keydown", e => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
  if (e.key >= "1" && e.key <= "7") human(+e.key - 1);
});
showSound(); newGame();
