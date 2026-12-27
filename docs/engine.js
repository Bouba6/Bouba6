// Connect Four rules and Gaïndé, the bot. No dependencies; works in the browser and in Node.
const C4 = (() => {
  const COLS = 7, ROWS = 6;
  const at = (c, r) => c * ROWS + r; // row 0 is the bottom
  const LINES = [];
  for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++)
    for (const [dc, dr] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
      const ec = c + 3 * dc, er = r + 3 * dr;
      if (ec < COLS && er >= 0 && er < ROWS)
        LINES.push([0, 1, 2, 3].map(i => at(c + i * dc, r + i * dr)));
    }
  const THROUGH = Array.from({ length: COLS * ROWS }, (_, i) => LINES.filter(l => l.includes(i)));
  const ORDER = [3, 2, 4, 1, 5, 0, 6];
  const WIN = 100000;

  const create = () => ({ cells: new Int8Array(COLS * ROWS), heights: new Int8Array(COLS), count: 0 });
  const canPlay = (b, c) => b.heights[c] < ROWS;
  const play = (b, c, p) => { const i = at(c, b.heights[c]++); b.cells[i] = p; b.count++; return i; };
  const undo = (b, c) => { b.cells[at(c, --b.heights[c])] = 0; b.count--; };
  const wins = (b, i) => {
    const p = b.cells[i];
    return THROUGH[i].some(l => l.every(k => b.cells[k] === p));
  };
  const winningCells = b => {
    const s = new Set();
    for (const l of LINES) {
      const p = b.cells[l[0]];
      if (p && l.every(k => b.cells[k] === p)) l.forEach(k => s.add(k));
    }
    return [...s];
  };

  const WEIGHT = [0, 1, 4, 16, 0];
  function evaluate(b, p) {
    let s = 0;
    for (const l of LINES) {
      let me = 0, them = 0;
      for (let k = 0; k < 4; k++) { const v = b.cells[l[k]]; if (v === p) me++; else if (v) them++; }
      if (!them) s += WEIGHT[me]; else if (!me) s -= WEIGHT[them];
    }
    return s;
  }

  const OUT_OF_TIME = {};
  function search(b, p, depth, alpha, beta, deadline) {
    if (b.count === COLS * ROWS) return 0;
    if (depth === 0) return evaluate(b, p);
    if (Date.now() > deadline) throw OUT_OF_TIME;
    for (const c of ORDER) {
      if (!canPlay(b, c)) continue;
      const i = play(b, c, p);
      let s;
      try { s = wins(b, i) ? WIN + depth : -search(b, 3 - p, depth - 1, -beta, -alpha, deadline); }
      finally { undo(b, c); }
      if (s > alpha) alpha = s;
      if (alpha >= beta) break;
    }
    return alpha;
  }
  function scores(b, p, depth, deadline) {
    const out = [];
    for (const c of ORDER) {
      if (!canPlay(b, c)) continue;
      const i = play(b, c, p);
      try {
        out.push({ c, s: wins(b, i) ? WIN + depth : -search(b, 3 - p, depth - 1, -Infinity, Infinity, deadline) });
      } finally { undo(b, c); }
    }
    return out;
  }
  const pick = (list, margin) => {
    const top = Math.max(...list.map(x => x.s));
    const best = list.filter(x => x.s >= top - margin);
    return best[Math.floor(Math.random() * best.length)].c;
  };

  // easy: sees one move ahead and often daydreams. medium: 4 moves. hard: as deep as time allows.
  function choose(b, p, level, ms = 450) {
    if (level === "easy") {
      const now = scores(b, p, 1, Infinity);
      if (now.some(x => x.s >= WIN)) return pick(now, 0);
      return Math.random() < 0.35 ? now[Math.floor(Math.random() * now.length)].c
        : pick(scores(b, p, 2, Infinity), 3);
    }
    if (level === "medium") return pick(scores(b, p, 4, Infinity), 2);
    const deadline = Date.now() + ms;
    let best = scores(b, p, 4, Infinity);
    try {
      for (let d = 5; d <= COLS * ROWS - b.count; d++) {
        best = scores(b, p, d, deadline);
        if (best.some(x => x.s >= WIN)) break;
      }
    } catch (e) { if (e !== OUT_OF_TIME) throw e; }
    return pick(best, 0);
  }
  return { COLS, ROWS, at, create, canPlay, play, undo, wins, winningCells, choose };
})();
if (typeof module !== "undefined") module.exports = C4;
