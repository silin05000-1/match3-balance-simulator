/* Match-3 Balance Simulator — client-side port of the Python engine. */
(() => {
  "use strict";

  const K = {
    BLOCKER: 1000,
    RAINBOW: 2000,
    LINE_H: 3000,
    LINE_V: 4000,
    BOMB: 5000,
    EMPTY: -1,
  };

  const $ = (id) => document.getElementById(id);

  function kindOf(v) {
    if (v === K.EMPTY) return "empty";
    if (v === K.BLOCKER) return "blocker";
    if (v === K.RAINBOW) return "rainbow";
    if (v >= K.LINE_H && v < K.LINE_H + 100) return "line_h";
    if (v >= K.LINE_V && v < K.LINE_V + 100) return "line_v";
    if (v >= K.BOMB && v < K.BOMB + 100) return "bomb";
    return "normal";
  }

  function colorOf(v) {
    if (v >= 0 && v < 100) return v;
    if (v >= K.LINE_H && v < K.LINE_H + 100) return v - K.LINE_H;
    if (v >= K.LINE_V && v < K.LINE_V + 100) return v - K.LINE_V;
    if (v >= K.BOMB && v < K.BOMB + 100) return v - K.BOMB;
    return -1;
  }

  function matchable(v) {
    return colorOf(v) >= 0;
  }

  function encodeSpecial(special, color) {
    if (special === K.RAINBOW) return K.RAINBOW;
    return special + color;
  }

  function idx(r, c, cols) {
    return r * cols + c;
  }

  function inBounds(r, c, cfg) {
    return r >= 0 && r < cfg.rows && c >= 0 && c < cfg.cols;
  }

  // -------------------------------------------------------------------------
  // RNG
  // -------------------------------------------------------------------------

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function makeRng(seed) {
    return seed === null || seed === undefined || seed === "" ? Math.random : mulberry32(Number(seed));
  }

  function rndInt(rng, n) {
    return Math.floor(rng() * n);
  }

  // -------------------------------------------------------------------------
  // Match detection
  // -------------------------------------------------------------------------

  function scanRuns(board, cfg, orientation) {
    const { rows, cols } = cfg;
    const runs = [];

    if (orientation === "h") {
      for (let r = 0; r < rows; r++) {
        let c = 0;
        while (c < cols) {
          const i = idx(r, c, cols);
          if (!matchable(board[i])) {
            c++;
            continue;
          }
          const color = colorOf(board[i]);
          const start = c;
          while (c + 1 < cols) {
            const next = idx(r, c + 1, cols);
            if (!matchable(board[next]) || colorOf(board[next]) !== color) break;
            c++;
          }
          const length = c - start + 1;
          if (length >= 3) {
            const cells = new Array(length);
            for (let k = 0; k < length; k++) cells[k] = idx(r, start + k, cols);
            runs.push({ cells, color, orientation: "h", length });
          }
          c++;
        }
      }
    } else {
      for (let c = 0; c < cols; c++) {
        let r = 0;
        while (r < rows) {
          const i = idx(r, c, cols);
          if (!matchable(board[i])) {
            r++;
            continue;
          }
          const color = colorOf(board[i]);
          const start = r;
          while (r + 1 < rows) {
            const next = idx(r + 1, c, cols);
            if (!matchable(board[next]) || colorOf(board[next]) !== color) break;
            r++;
          }
          const length = r - start + 1;
          if (length >= 3) {
            const cells = new Array(length);
            for (let k = 0; k < length; k++) cells[k] = idx(start + k, c, cols);
            runs.push({ cells, color, orientation: "v", length });
          }
          r++;
        }
      }
    }
    return runs;
  }

  function mergeRuns(runs) {
    if (!runs.length) return [];
    const parent = runs.map((_, i) => i);
    const find = (x) => {
      while (parent[x] !== x) {
        parent[x] = parent[parent[x]];
        x = parent[x];
      }
      return x;
    };
    const union = (a, b) => {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent[rb] = ra;
    };

    for (let i = 0; i < runs.length; i++) {
      const cellsI = runs[i].cells;
      for (let j = i + 1; j < runs.length; j++) {
        if (runs[i].color !== runs[j].color) continue;
        if (cellsI.some((cell) => runs[j].cells.indexOf(cell) >= 0)) union(i, j);
      }
    }

    const buckets = new Map();
    runs.forEach((run, i) => {
      const root = find(i);
      if (!buckets.has(root)) buckets.set(root, []);
      buckets.get(root).push(run);
    });

    const groups = [];
    for (const members of buckets.values()) {
      const cells = [];
      for (const member of members) {
        for (const cell of member.cells) {
          if (cells.indexOf(cell) < 0) cells.push(cell);
        }
      }
      cells.sort((a, b) => a - b);
      const maxLen = Math.max(...members.map((member) => member.length));
      const shapes = new Set(members.map((member) => member.orientation));

      let special = 0;
      if (maxLen >= 5) special = K.RAINBOW;
      else if (shapes.has("h") && shapes.has("v")) special = K.BOMB;
      else if (maxLen === 4) {
        const length4 = members.find((member) => member.length === 4);
        special = length4.orientation === "h" ? K.LINE_H : K.LINE_V;
      }

      groups.push({ cells, color: members[0].color, special, maxLen, shapes: [...shapes] });
    }
    return groups;
  }

  function findMatches(board, cfg) {
    return mergeRuns(scanRuns(board, cfg, "h").concat(scanRuns(board, cfg, "v")));
  }

  // -------------------------------------------------------------------------
  // Board mechanics
  // -------------------------------------------------------------------------

  function effectCells(board, cfg, cell) {
    const { rows, cols } = cfg;
    const r = Math.floor(cell / cols);
    const c = cell % cols;
    const kind = kindOf(board[cell]);
    const result = [];
    if (kind === "line_h") {
      for (let x = 0; x < cols; x++) result.push(idx(r, x, cols));
    } else if (kind === "line_v") {
      for (let x = 0; x < rows; x++) result.push(idx(x, c, cols));
    } else if (kind === "bomb") {
      for (let x = Math.max(0, r - 1); x <= Math.min(rows - 1, r + 1); x++) {
        for (let y = Math.max(0, c - 1); y <= Math.min(cols - 1, c + 1); y++) {
          result.push(idx(x, y, cols));
        }
      }
    }
    return result;
  }

  function applyGravity(board, cfg, rng) {
    const { rows, cols, num_colors } = cfg;
    for (let c = 0; c < cols; c++) {
      let write = rows - 1;
      for (let r = rows - 1; r >= 0; r--) {
        const i = idx(r, c, cols);
        const value = board[i];
        if (value === K.BLOCKER) {
          write = r - 1;
          continue;
        }
        if (value !== K.EMPTY) {
          board[idx(write, c, cols)] = value;
          if (write !== r) board[i] = K.EMPTY;
          write--;
        }
      }
      for (let r = write; r >= 0; r--) {
        const i = idx(r, c, cols);
        if (board[i] !== K.BLOCKER) board[i] = rndInt(rng, num_colors);
      }
    }
  }

  function resolveCascades(board, cfg, rng, preferred = -1, maxCascades = 30, initialGroups = null) {
    let score = 0;
    let cascades = 0;
    let maxMultiplier = 1;
    let specials = 0;
    const collected = new Array(cfg.num_colors).fill(0);
    let groups = initialGroups;

    while (cascades < maxCascades) {
      if (!groups) groups = findMatches(board, cfg);
      if (!groups.length) break;
      cascades++;
      maxMultiplier = cascades;

      const toClear = new Set();
      const spawns = new Map();

      for (const group of groups) {
        for (const cell of group.cells) toClear.add(cell);
        if (group.special) {
          const spawn =
            cascades === 1 && preferred >= 0 && group.cells.includes(preferred)
              ? preferred
              : group.cells[Math.floor(group.cells.length / 2)];
          spawns.set(spawn, { special: group.special, color: group.color });
        }
        for (const cell of group.cells) {
          const kind = kindOf(board[cell]);
          if (kind === "line_h" || kind === "line_v" || kind === "bomb") {
            for (const affected of effectCells(board, cfg, cell)) toClear.add(affected);
          }
        }
      }

      for (const cell of spawns.keys()) toClear.delete(cell);

      let cleared = 0;
      for (const cell of toClear) {
        const value = board[cell];
        if (value === K.BLOCKER || value === K.EMPTY) continue;
        const color = colorOf(value);
        if (color >= 0 && color < collected.length) collected[color]++;
        board[cell] = K.EMPTY;
        cleared++;
      }

      for (const [cell, info] of spawns.entries()) {
        board[cell] = encodeSpecial(info.special, info.color);
        specials++;
      }

      score += cleared * 10 * cascades + spawns.size * 60;
      applyGravity(board, cfg, rng);
      groups = null;
    }

    return { score, cascades, maxMultiplier, specials, collected };
  }

  function clearRainbow(board, cfg, rng, targetColor) {
    const toClear = [];
    for (let i = 0; i < board.length; i++) {
      const value = board[i];
      if (value === K.BLOCKER || value === K.EMPTY) continue;
      if (targetColor === null || colorOf(value) === targetColor) toClear.push(i);
    }
    const collected = new Array(cfg.num_colors).fill(0);
    for (const cell of toClear) {
      const color = colorOf(board[cell]);
      if (color >= 0 && color < collected.length) collected[color]++;
      board[cell] = K.EMPTY;
    }
    applyGravity(board, cfg, rng);
    return { score: toClear.length * 25, cascades: 1, maxMultiplier: 1, specials: 0, collected };
  }

  function swap(board, a, b) {
    const tmp = board[a];
    board[a] = board[b];
    board[b] = tmp;
  }

  function adjacent(a, b, cols) {
    const ra = Math.floor(a / cols);
    const ca = a % cols;
    const rb = Math.floor(b / cols);
    const cb = b % cols;
    return Math.abs(ra - rb) + Math.abs(ca - cb) === 1;
  }

  function tryMove(board, cfg, rng, a, b, firstGroups = null) {
    if (!adjacent(a, b, cfg.cols)) return { ok: false, result: null };
    if (board[a] === K.BLOCKER || board[b] === K.BLOCKER) return { ok: false, result: null };

    const first = board[a];
    const second = board[b];
    swap(board, a, b);

    if (kindOf(first) === "rainbow" || kindOf(second) === "rainbow") {
      let target = null;
      if (!(kindOf(first) === "rainbow" && kindOf(second) === "rainbow")) {
        target = kindOf(first) === "rainbow" ? colorOf(second) : colorOf(first);
      }
      return { ok: true, result: clearRainbow(board, cfg, rng, target) };
    }

    let groups = firstGroups;
    if (!groups) groups = findMatches(board, cfg);
    if (!groups.length) {
      swap(board, a, b);
      return { ok: false, result: null };
    }
    return { ok: true, result: resolveCascades(board, cfg, rng, b, 30, groups) };
  }

  // Single hot-path pass: find valid swaps and score them once.
  function lineLengthAt(board, cfg, pos, orientation) {
    const color = colorOf(board[pos]);
    if (color < 0) return 0;
    const { rows, cols } = cfg;
    const r = Math.floor(pos / cols);
    const c = pos % cols;
    const dr = orientation === "h" ? 0 : 1;
    const dc = orientation === "h" ? 1 : 0;
    let count = 1;
    let nr = r + dr;
    let nc = c + dc;
    while (inBounds(nr, nc, cfg) && colorOf(board[idx(nr, nc, cols)]) === color) {
      count++;
      if (count >= 5) return 5;
      nr += dr;
      nc += dc;
    }
    nr = r - dr;
    nc = c - dc;
    while (inBounds(nr, nc, cfg) && colorOf(board[idx(nr, nc, cols)]) === color) {
      count++;
      if (count >= 5) return 5;
      nr -= dr;
      nc -= dc;
    }
    return count;
  }

  function scoreMoves(board, cfg, needWeights = true) {
    const { rows, cols } = cfg;
    const moves = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const a = idx(r, c, cols);
        if (board[a] === K.BLOCKER) continue;
        const dirs = [[0, 1], [1, 0]];
        for (let d = 0; d < dirs.length; d++) {
          const nr = r + dirs[d][0];
          const nc = c + dirs[d][1];
          if (!inBounds(nr, nc, cfg)) continue;
          const b = idx(nr, nc, cols);
          if (board[b] === K.BLOCKER) continue;
          if (colorOf(board[a]) === colorOf(board[b])) continue;

          swap(board, a, b);
          let weight = -Infinity;
          if (kindOf(board[a]) === "rainbow" || kindOf(board[b]) === "rainbow") {
            weight = needWeights ? 200 + rows * cols : 0;
          } else {
            const h1 = lineLengthAt(board, cfg, a, "h");
            const v1 = lineLengthAt(board, cfg, a, "v");
            const h2 = lineLengthAt(board, cfg, b, "h");
            const v2 = lineLengthAt(board, cfg, b, "v");
            let hasH = false;
            let hasV = false;
            if (h1 >= 3 || h2 >= 3) hasH = true;
            if (v1 >= 3 || v2 >= 3) hasV = true;
            if (hasH || hasV) {
              weight = needWeights ? 0 : 0;
              if (needWeights) {
                const longest = Math.max(h1, v1, h2, v2);
                const bonus = longest >= 5 ? 100 : longest === 4 ? 40 : 0;
                weight += longest * 10 + bonus;
                if (hasH && hasV) weight += 60;
                weight += r * 3 + Math.floor(b / cols) * 1.5;
              }
            }
          }
          swap(board, a, b);

          if (weight > -Infinity) moves.push({ a, b, weight, groups: null });
        }
      }
    }
    return moves;
  }

  function chooseMove(board, cfg, rng, strategy) {
    const moves = scoreMoves(board, cfg, strategy === "greedy");
    if (!moves.length) return null;
    if (strategy === "random") return moves[rndInt(rng, moves.length)];
    let best = moves[0];
    for (let i = 1; i < moves.length; i++) {
      if (moves[i].weight > best.weight) best = moves[i];
    }
    return best;
  }

  function generateBoard(cfg, rng) {
    const size = cfg.rows * cfg.cols;
    // Build a board without initial matches directly instead of rejection sampling.
    const build = (ratio) => {
      const board = new Int32Array(size);
      for (let r = 0; r < cfg.rows; r++) {
        for (let c = 0; c < cfg.cols; c++) {
          const i = idx(r, c, cfg.cols);
          if (rng() < ratio) {
            board[i] = K.BLOCKER;
            continue;
          }
          let banned1 = -1;
          let banned2 = -1;
          if (c >= 2) {
            const left1 = board[i - 1];
            const left2 = board[i - 2];
            if (matchable(left1) && colorOf(left1) === colorOf(left2)) banned1 = colorOf(left1);
          }
          if (r >= 2) {
            const up1 = board[i - cfg.cols];
            const up2 = board[i - 2 * cfg.cols];
            if (matchable(up1) && colorOf(up1) === colorOf(up2)) banned2 = colorOf(up1);
          }
          let color = rndInt(rng, cfg.num_colors);
          while (color === banned1 || color === banned2) color = (color + 1) % cfg.num_colors;
          board[i] = color;
        }
      }
      return board;
    };

    for (let attempt = 0; attempt < 3; attempt++) {
      const board = build(cfg.blocker_ratio);
      if (scoreMoves(board, cfg, false).length) return board;
    }

    // Guarantee at least one valid swap by planting a C-C-D-C pattern in a row.
    for (let attempt = 0; attempt < 5; attempt++) {
      const board = build(attempt < 2 ? cfg.blocker_ratio : 0);
      for (let r = 0; r < cfg.rows; r++) {
        for (let c = 0; c + 3 < cfg.cols; c++) {
          const cells = [idx(r, c, cfg.cols), idx(r, c + 1, cfg.cols), idx(r, c + 2, cfg.cols), idx(r, c + 3, cfg.cols)];
          if (cells.some((cell) => board[cell] === K.BLOCKER)) continue;
          const color = rndInt(rng, cfg.num_colors);
          const other = (color + 1) % cfg.num_colors;
          board[cells[0]] = color;
          board[cells[1]] = color;
          board[cells[2]] = other;
          board[cells[3]] = color;
          return board;
        }
      }
    }
    return build(0);
  }

  function goalReached(score, collected, cfg) {
    if (cfg.target_score !== null && score >= cfg.target_score) return true;
    if (cfg.target_color !== null) {
      return (collected[cfg.target_color] || 0) >= cfg.target_color_count;
    }
    return false;
  }

  function runGame(cfg, rng) {
    const board = generateBoard(cfg, rng);
    const collected = new Array(cfg.num_colors).fill(0);
    let score = 0;
    let cascades = 0;
    let maxMultiplier = 1;
    let movesUsed = 0;

    for (let moveNumber = 0; moveNumber < cfg.max_moves; moveNumber++) {
      const move = chooseMove(board, cfg, rng, cfg.strategy);
      if (!move) break;
      const { ok, result } = tryMove(board, cfg, rng, move.a, move.b, move.groups);
      if (!ok) break;
      movesUsed++;
      score += result.score;
      cascades += result.cascades;
      maxMultiplier = Math.max(maxMultiplier, result.maxMultiplier);
      for (let color = 0; color < collected.length; color++) {
        collected[color] += result.collected[color] || 0;
      }
      if (goalReached(score, collected, cfg)) break;
    }

    return {
      board,
      win: goalReached(score, collected, cfg),
      score,
      movesUsed,
      movesLeft: cfg.max_moves - movesUsed,
      cascades,
      maxMultiplier,
    };
  }

  function runMonteCarlo(cfg) {
    const rng = makeRng(cfg.seed);
    const games = cfg.games;
    let wins = 0;
    let scoreSum = 0;
    let movesLeftSum = 0;
    let cascadesSum = 0;
    let comboSum = 0;
    let nearMiss = 0;
    const distribution = {};
    const distributionWins = {};
    const distributionLosses = {};
    for (let i = 0; i <= cfg.max_moves; i++) {
      distribution[i] = 0;
      distributionWins[i] = 0;
      distributionLosses[i] = 0;
    }

    let last = null;
    for (let i = 0; i < games; i++) {
      const game = runGame(cfg, rng);
      last = game;
      if (game.win) wins++;
      else if (game.movesLeft >= 1 && game.movesLeft <= 2) nearMiss++;
      scoreSum += game.score;
      movesLeftSum += game.movesLeft;
      cascadesSum += game.cascades;
      comboSum += game.maxMultiplier;
      distribution[game.movesLeft]++;
      if (game.win) distributionWins[game.movesLeft]++;
      else distributionLosses[game.movesLeft]++;
    }

    const winrate = Math.round((wins / games) * 10000) / 100;
    return {
      games,
      winrate,
      avg_moves_left: Math.round((movesLeftSum / games) * 100) / 100,
      avg_score: Math.round(scoreSum / games),
      avg_cascades: Math.round((cascadesSum / games) * 100) / 100,
      avg_combo_multiplier: Math.round((comboSum / games) * 100) / 100,
      near_miss_rate: Math.round((nearMiss / games) * 10000) / 100,
      distribution_moves_left: distribution,
      distribution_wins_left: distributionWins,
      distribution_losses_left: distributionLosses,
      difficulty_label: difficultyLabel(winrate),
      demo: last,
      config: cfg,
    };
  }

  function difficultyLabel(winrate) {
    if (winrate > 75) return "Too Easy";
    if (winrate >= 35) return "Balanced";
    if (winrate >= 15) return "Hard";
    return "Paywall / Spike";
  }

  // -------------------------------------------------------------------------
  // UI
  // -------------------------------------------------------------------------

  const PRESETS = {
    tutorial: {
      size: 6, colors: 4, moves: 25, blockers: 0, goalType: "score", target: 600, games: 300,
    },
    standard: {
      size: 8, colors: 5, moves: 20, blockers: 5, goalType: "score", target: 1200, games: 500,
    },
    boss: {
      size: 9, colors: 6, moves: 16, blockers: 20, goalType: "collect", targetColor: 2,
      targetCount: 45, games: 500,
    },
  };

  function readConfig() {
    const size = Number($("board-size").value);
    const goalType = $("goal-type").value;
    const seedValue = $("seed").value.trim();
    return {
      rows: size,
      cols: size,
      num_colors: Number($("colors").value),
      max_moves: Number($("moves").value),
      blocker_ratio: Number($("blockers").value) / 100,
      target_score: goalType === "score" ? Number($("target-score").value) : null,
      target_color: goalType === "collect" ? Number($("target-color").value) : null,
      target_color_count: goalType === "collect" ? Number($("target-count").value) : null,
      strategy: $("strategy").value,
      games: Number($("games").value),
      seed: seedValue === "" ? null : Number(seedValue),
    };
  }

  function syncGoalFields() {
    const isCollect = $("goal-type").value === "collect";
    $("target-score-field").classList.toggle("hidden", isCollect);
    $("target-color-field").classList.toggle("hidden", !isCollect);
    $("target-count-field").classList.toggle("hidden", !isCollect);
  }

  function applyPreset(name) {
    const preset = PRESETS[name];
    if (!preset) return;
    $("board-size").value = String(preset.size);
    $("colors").value = String(preset.colors);
    $("moves").value = String(preset.moves);
    $("blockers").value = String(preset.blockers);
    $("games").value = String(preset.games);
    $("goal-type").value = preset.goalType;
    if (preset.goalType === "score") $("target-score").value = String(preset.target);
    else {
      $("target-color").value = String(preset.targetColor);
      $("target-count").value = String(preset.targetCount);
    }
    syncGoalFields();
    document.querySelectorAll(".preset").forEach((button) => {
      button.classList.toggle("active", button.dataset.preset === name);
    });
  }

  function setStatus(text, className = "") {
    const status = $("status");
    status.textContent = text;
    status.className = `status ${className}`.trim();
  }

  function renderKpis(report) {
    $("kpi-winrate").textContent = `${report.winrate}%`;
    $("kpi-moves").textContent = report.avg_moves_left.toFixed(2);
    $("kpi-combo").textContent = report.avg_combo_multiplier.toFixed(2);
    $("kpi-nearmiss").textContent = `${report.near_miss_rate}%`;

    const verdict = $("verdict");
    verdict.textContent = report.difficulty_label;
    const classMap = {
      "Too Easy": "badge-easy",
      Balanced: "badge-balanced",
      Hard: "badge-hard",
      "Paywall / Spike": "badge-spike",
    };
    verdict.className = `badge ${classMap[report.difficulty_label] || "badge-idle"}`;
  }

  function drawChart(report) {
    const canvas = $("chart");
    const ctx = canvas.getContext("2d");
    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth || 860;
    const height = 260;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const pad = { left: 42, right: 12, top: 16, bottom: 34 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;
    const maxMoves = report.config.max_moves;
    const barCount = maxMoves + 1;
    const barW = plotW / barCount;
    const total = report.distribution_moves_left;
    const maxCount = Math.max(1, ...Object.values(total));

    ctx.strokeStyle = "rgba(147,161,191,.22)";
    ctx.lineWidth = 1;
    ctx.fillStyle = "#93a1bf";
    ctx.font = "11px system-ui, sans-serif";
    ctx.textAlign = "right";
    for (let tick = 0; tick <= 4; tick++) {
      const y = pad.top + plotH - (plotH * tick) / 4;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(width - pad.right, y);
      ctx.stroke();
      ctx.fillText(String(Math.round((maxCount * tick) / 4)), pad.left - 8, y + 4);
    }

    for (let i = 0; i <= maxMoves; i++) {
      const x = pad.left + i * barW;
      const winCount = report.distribution_wins_left[i] || 0;
      const lossCount = report.distribution_losses_left[i] || 0;
      const nearCount = i >= 1 && i <= 2 ? lossCount : 0;
      const hardLossCount = lossCount - nearCount;

      const hWin = (winCount / maxCount) * plotH;
      const hNear = (nearCount / maxCount) * plotH;
      const hLoss = (hardLossCount / maxCount) * plotH;
      const baseY = pad.top + plotH;

      ctx.fillStyle = "rgba(251,113,133,.85)";
      ctx.fillRect(x + 1, baseY - hLoss, Math.max(1, barW - 2), hLoss);
      ctx.fillStyle = "rgba(251,191,36,.9)";
      ctx.fillRect(x + 1, baseY - hLoss - hNear, Math.max(1, barW - 2), hNear);
      ctx.fillStyle = "rgba(110,231,183,.88)";
      ctx.fillRect(x + 1, baseY - hLoss - hNear - hWin, Math.max(1, barW - 2), hWin);

      if (i % 5 === 0 || i === maxMoves) {
        ctx.fillStyle = "#93a1bf";
        ctx.textAlign = "center";
        ctx.fillText(String(i), x + barW / 2, height - 12);
      }
    }

    ctx.fillStyle = "#93a1bf";
    ctx.textAlign = "left";
    ctx.fillText("ход осталось", pad.left, height - 12);
  }

  function renderBoard(report) {
    const cfg = report.config;
    const board = report.demo.board;
    const host = $("demo-board");
    host.classList.remove("empty-board");
    host.style.gridTemplateColumns = `repeat(${cfg.cols}, 1fr)`;
    host.textContent = "";

    const icons = { blocker: "▧", rainbow: "★", line_h: "→", line_v: "↓", bomb: "✹" };
    for (let i = 0; i < board.length; i++) {
      const cell = document.createElement("div");
      const kind = kindOf(board[i]);
      const color = colorOf(board[i]);
      cell.className = "tile";
      if (kind === "normal") cell.classList.add(`c${Math.max(0, color % 6)}`);
      else cell.classList.add(kind);
      if (kind === "line_h" || kind === "line_v" || kind === "bomb") {
        cell.classList.add(`c${Math.max(0, color % 6)}`);
      }
      cell.textContent = icons[kind] || "";
      cell.title = `${kind}${color >= 0 ? ` · color ${color}` : ""}`;
      host.appendChild(cell);
    }

    const winText = report.demo.win ? "цель достигнута" : "цель не достигнута";
    $("demo-meta").textContent = `${winText} · очков: ${report.demo.score} · ходов осталось: ${report.demo.movesLeft}`;
  }

  let lastReport = null;

  function run() {
    const button = $("run");
    button.disabled = true;
    setStatus("Считаем…", "busy");
    // Give the browser one frame to paint the busy state before the batch.
    requestAnimationFrame(() => {
      setTimeout(() => {
        try {
          const started = performance.now();
          const report = runMonteCarlo(readConfig());
          const elapsed = Math.round(performance.now() - started);
          lastReport = report;
          renderKpis(report);
          drawChart(report);
          renderBoard(report);
          setStatus(`Готово · ${elapsed} мс`, "done");
        } catch (error) {
          console.error(error);
          setStatus(`Ошибка: ${error.message}`, "");
        } finally {
          button.disabled = false;
        }
      }, 20);
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    $("goal-type").addEventListener("change", syncGoalFields);
    $("run").addEventListener("click", run);
    document.querySelectorAll(".preset").forEach((button) => {
      button.addEventListener("click", () => applyPreset(button.dataset.preset));
    });
    window.addEventListener("resize", () => {
      if (lastReport) drawChart(lastReport);
    });
    applyPreset("standard");
    syncGoalFields();
    run();
  });

  // Small hook for automated checks in Node; harmless in the browser.
  if (typeof window !== "undefined") {
    window.__M3__ = { runMonteCarlo, runGame, findMatches, generateBoard, makeRng, difficultyLabel };
  }
})();
