'use strict';
// Random board generator: walls, balls, goals and (since 4.9.0) fixed arrows, teleports, tunnels and switch-controlled gates.
// Rotating arrows, switchable teleports and hexes are not generated yet.
// Strategy ("forward construction"): build clumps, partitioned rooms, irregular corridors or maze walls, place the static elements, put the four balls on random cells and walk FORWARDS with random
// legal moves, every one simulated by the game engine itself (Core.applyMove, so no rule is re-implemented here). All balls dock at the end: the walk
// stops once a shared move quota is met, every ball has moved at least twice, every element group is meaningful and every ball stands on a cell without an
// element; those cells become the goals (ordinary goal cells are never revisited; successful switch presses may repeat). No ball is docked before
// the end, so balls can step aside and come back to serve as stoppers for each other. The walk prefers moves that end against another ball and moves
// that use an element no earlier move used (an element is "used" by a move if the same move ends differently without it: a counterfactual engine run).
// Moves weakly favor wall-only slide distance, and eligible endpoints favor stopper use as well as distance. Elements nothing uses are dropped.
// With an exact solver, rank candidates by decision difficulty, not merely by the number of moves.
// Generator.generate({width, height, solve, seconds, minMoves}) -> Promise<{board, route, moves, ...} | {failed} | null> (see generate()).   Requires engine.js (Core) and codec.js (Codec).
// (Until 4.10.0 the walk ran backwards from a solved board; the forward walk is about twice as fast per candidate and gives longer optimal routes.
// 4.10.0 docked each ball as soon as it had made its own quota of moves, which often left one ball alone among three frozen ones; since 4.11.0 all balls dock at the end.)
const Generator = (() => {
  const DIRS = ['u', 'd', 'l', 'r'], DX = { u: 0, d: 0, l: -1, r: 1 }, DY = { u: 1, d: -1, l: 0, r: 0 }, OPP = { u: 'd', d: 'u', l: 'r', r: 'l' };
  const COLORS = ['R', 'G', 'B', 'Y'];
  const prepared = new WeakMap(); // static engine tables per board object (boards are never changed after creation here)
  const statics = board => { let p = prepared.get(board); if (!p) { p = Core.prepare(board); p.light = true; prepared.set(board, p); } return p; };
  const move = (state, board, id, d) => Core.applyMove(state, board, id, d, [], statics(board));
  const rnd = n => Math.floor(Math.random() * n);
  const pick = list => list[rnd(list.length)];
  const shuffled = list => { const a = list.slice(); for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const key = (x, y) => `${x},${y}`;
  const weighted = table => { const e = Object.entries(table); let r = Math.random() * e.reduce((a, [, v]) => a + v, 0); for (const [k, v] of e) if ((r -= v) < 0) return k; return e[e.length - 1][0]; };

  // ---- Catalog statistics (300 real levels, 2026-11-29; hexes and rotating arrows left out) ----
  // Share of levels containing the mechanic, and the distribution of its size when present (number of levels).
  const RATES = { arrows: 0.30, teleports: 0.40, tunnels: 0.15, gates: 0.30 };
  const TABLES = {
    arrows: { 1: 8, 2: 17, 3: 6, 4: 14, 5: 11, 6: 8, 7: 3, 8: 8, 9: 3, 10: 4, 11: 3, 12: 3, 16: 1 },
    teleports: { 2: 33, 4: 32, 5: 12, 6: 13, 8: 27, 10: 2 }, // endpoints
    tunnels: { 1: 14, 2: 16, 3: 8, 4: 7, 7: 1 },             // pairs
    gates: { 1: 9, 2: 25, 3: 8, 4: 18, 5: 7, 6: 6, 7: 2, 8: 3, 9: 1, 10: 3, 11: 1, 13: 1, 14: 1, 15: 1, 16: 1 },
    groups: { 1: 47, 2: 19, 3: 21 },                        // switch groups on levels with gates (the catalog's 4+ groups are folded into 3: gates are capped at MAX_GATES)
  };
  const MAX_GATES = 5; // the catalog has up to 20 gates, but gates the optimal route does not need are clutter; fewer, more meaningful gates (user, 2026-11-30)
  // Board sizes of the 230 catalog levels with 48 <= area <= 100 and height >= 6 (number of levels; the catalog's 70 smaller or flatter boards are left out on purpose).
  const SIZES = { '10x6': 114, '10x8': 21, '9x6': 14, '10x7': 12, '12x8': 12, '11x7': 10, '12x7': 6, '8x6': 4, '9x7': 4, '11x6': 4, '7x7': 4, '9x8': 4, '8x7': 4, '8x8': 3, '11x9': 3, '9x9': 2, '10x10': 2, '7x9': 1, '6x8': 1, '13x7': 1, '13x6': 1, '8x9': 1 };
  const randomSize = () => { const [width, height] = weighted(SIZES).split('x').map(Number); return { width, height }; };
  const TUNNEL_GEOMETRY = { opposite: 52, perpendicular: 32, same: 11, aligned: 4 }; // pair relation of the two openings

  /** What a board will contain: element counts drawn like the catalog (arrows, gates and tunnels scale with the board area, 65 cells = 1). */
  function makeProfile(w, h) {
    const scale = Math.min(1.6, Math.max(0.5, w * h / 65)), profile = { arrows: 0, teleports: 0, tunnels: 0, groups: [] };
    if (Math.random() < RATES.arrows) profile.arrows = Math.max(1, Math.round(+weighted(TABLES.arrows) * scale));
    if (Math.random() < RATES.teleports) profile.teleports = +weighted(TABLES.teleports);
    if (Math.random() < RATES.tunnels) profile.tunnels = Math.max(1, Math.round(+weighted(TABLES.tunnels) * scale));
    if (Math.random() < RATES.gates) {
      const total = Math.min(MAX_GATES, Math.max(1, Math.round(+weighted(TABLES.gates) * scale))), count = Math.min(+weighted(TABLES.groups), total);
      const sizes = Array(count).fill(1);
      for (let i = count; i < total; i++) sizes[rnd(count)]++;
      profile.groups = sizes.map(size => ({ size, switches: Math.random() < 0.22 ? 2 : 1 }));
    }
    return profile;
  }

  /** Teleport endpoints of a profile as {color, family}: coloured pairs, a universal pair, or a universal hub with single endpoints (engine pairing is by colour). */
  function teleportPlan(n) {
    const colors = shuffled(COLORS), plan = [];
    const add = (color, family, times) => { for (let i = 0; i < times; i++) plan.push({ color, family }); };
    if (n % 2 === 0) {
      const universal = Math.random() < 0.3, pairs = Math.min(4, (n - (universal ? 2 : 0)) / 2);
      if (universal) add('*', '*', 2);
      for (let i = 0; i < pairs; i++) add(colors[i], colors[i], 2);
    } else {
      const options = [];
      for (let s = 1; s <= 4; s++) for (let p = 0; p <= 3; p++) if (1 + s + 2 * p === n && s + p <= 4) options.push({ s, p });
      const { s, p } = pick(options.length ? options : [{ s: 1, p: 0 }]);
      add('*', 'hub', 1);
      for (let i = 0; i < s; i++) add(colors[i], 'hub', 1);
      for (let i = 0; i < p; i++) add(colors[s + i], colors[s + i], 2);
    }
    return plan;
  }

  // Real levels: median wall density 0.30 (middle half 0.18-0.40), walls mostly in bars and blobs (only 8% isolated cells), about a
  // quarter mirror-symmetric. Bars of 2-5 cells plus a few single cells, optionally mirrored left/right.
  function makeClumpWalls(w, h) {
    const mirror = w >= 4 && Math.random() < 0.25, maxX = mirror ? Math.ceil(w / 2) : w;
    const target = Math.round((0.18 + Math.random() * 0.22) * maxX * h);
    const walls = new Set();
    for (let guard = 0; walls.size < target && guard < 1000; guard++) {
      let x = 1 + rnd(maxX), y = 1 + rnd(h);
      if (Math.random() < 0.3) { walls.add(key(x, y)); continue; }
      const d = pick(DIRS), length = 2 + rnd(4);
      for (let i = 0; i < length && walls.size < target; i++, x += DX[d], y += DY[d]) {
        if (x < 1 || x > maxX || y < 1 || y > h) break;
        walls.add(key(x, y));
      }
    }
    if (mirror) for (const k of [...walls]) { const [x, y] = k.split(',').map(Number); walls.add(key(w + 1 - x, y)); }
    return walls;
  }

  // Carve a randomized spanning tree on a two-cell lattice. A mostly depth-first growth order
  // creates long winding passages; a few side pockets and extra links give balls room to pass.
  function makeMazeWalls(w, h) {
    const sx = w % 2 ? 1 : 1 + rnd(2), sy = h % 2 ? 1 : 1 + rnd(2);
    const nodes = [];
    for (let y = sy; y <= h; y += 2) for (let x = sx; x <= w; x += 2) nodes.push({ x, y });
    const start = pick(nodes), floor = new Set([key(start.x, start.y)]), active = [start];
    const depthBias = 0.70 + Math.random() * 0.30;
    while (active.length) {
      const at = Math.random() < depthBias ? active.length - 1 : rnd(active.length), c = active[at];
      const next = DIRS.map(d => ({ x: c.x + 2 * DX[d], y: c.y + 2 * DY[d] }))
        .filter(p => p.x >= sx && p.x <= w && p.y >= sy && p.y <= h && !floor.has(key(p.x, p.y)));
      if (!next.length) { active.splice(at, 1); continue; }
      const p = pick(next);
      floor.add(key(p.x, p.y)); floor.add(key((p.x + c.x) / 2, (p.y + c.y) / 2)); active.push(p);
    }
    const walls = new Set(), cells = [];
    for (let y = 1; y <= h; y++) for (let x = 1; x <= w; x++) if (!floor.has(key(x, y))) cells.push({ x, y });
    const loopRate = 0.02 + Math.random() * 0.14, pocketRate = 0.06 + Math.random() * 0.16;
    for (const c of shuffled(cells)) {
      const n = DIRS.filter(d => floor.has(key(c.x + DX[d], c.y + DY[d]))).length;
      if (n && Math.random() < (n >= 2 ? loopRate : pocketRate)) floor.add(key(c.x, c.y));
    }
    for (const c of cells) if (!floor.has(key(c.x, c.y))) walls.add(key(c.x, c.y));
    return walls;
  }

  // Partition irregularly sized open rooms with bars containing one or two
  // openings. Add shorter wall bars between and within rooms for local stoppers.
  // The final connectivity check is shared with the other wall families.
  function makeRoomWalls(w, h) {
    const walls = new Set(), keep = new Set(), rooms = [{ x1: 1, y1: 1, x2: w, y2: h }];
    const splits = 1 + rnd(3);
    for (let i = 0; i < splits; i++) {
      const choices = [];
      for (const r of rooms) {
        for (let x = r.x1 + 2; x <= r.x2 - 2; x++) if (r.y2 > r.y1) choices.push({ r, v: true, at: x });
        for (let y = r.y1 + 2; y <= r.y2 - 2; y++) if (r.x2 > r.x1) choices.push({ r, v: false, at: y });
      }
      if (!choices.length) break;
      const { r, v, at } = pick(choices), lo = v ? r.y1 : r.x1, hi = v ? r.y2 : r.x2;
      const holes = new Set([lo + rnd(hi - lo + 1)]);
      if (hi - lo >= 3 && Math.random() < 0.30) holes.add(lo + rnd(hi - lo + 1));
      for (let p = lo; p <= hi; p++) {
        const x = v ? at : p, y = v ? p : at, k = key(x, y);
        if (holes.has(p) || keep.has(k)) {
          keep.add(k);
          // Protect the cells on either side of a doorway from later wall bars.
          keep.add(key(x + (v ? 1 : 0), y + (v ? 0 : 1)));
          keep.add(key(x - (v ? 1 : 0), y - (v ? 0 : 1)));
        } else walls.add(k);
      }
      rooms.splice(rooms.indexOf(r), 1);
      if (v) rooms.push({ ...r, x2: at - 1 }, { ...r, x1: at + 1 });
      else rooms.push({ ...r, y2: at - 1 }, { ...r, y1: at + 1 });
    }
    const target = Math.round((0.24 + Math.random() * 0.19) * w * h);
    for (let guard = 0; walls.size < target && guard < 200; guard++) {
      let x = 1 + rnd(w), y = 1 + rnd(h);
      const d = pick(DIRS), length = 1 + rnd(4);
      for (let i = 0; i < length && walls.size < target; i++, x += DX[d], y += DY[d]) {
        if (x < 1 || x > w || y < 1 || y > h || keep.has(key(x, y))) break;
        walls.add(key(x, y));
      }
    }
    return walls;
  }

  // Grow a connected, irregular passage network directly on the cell grid:
  // new passage cells touch exactly one existing floor cell. Unlike a lattice
  // maze, turns and junctions need not sit on alternating rows or columns.
  // Widen a few places into rooms or pockets, preserving some bottlenecks.
  function makeOrganicWalls(w, h) {
    const start = { x: 1 + rnd(w), y: 1 + rnd(h) };
    const free = new Set([key(start.x, start.y)]), active = [start];
    const inside = p => p.x >= 1 && p.x <= w && p.y >= 1 && p.y <= h;
    const neighbors = p => DIRS.map(d => ({ x: p.x + DX[d], y: p.y + DY[d] }));
    const touches = p => neighbors(p).filter(q => free.has(key(q.x, q.y))).length;
    const depthBias = 0.65 + Math.random() * 0.35;
    const target = Math.round((0.48 + Math.random() * 0.10) * w * h);
    while (active.length && free.size < target) {
      const at = Math.random() < depthBias ? active.length - 1 : rnd(active.length);
      const next = neighbors(active[at]).filter(p => inside(p) && !free.has(key(p.x, p.y)) && touches(p) === 1);
      if (!next.length) { active.splice(at, 1); continue; }
      const p = pick(next); free.add(key(p.x, p.y)); active.push(p);
    }
    const rooms = rnd(3);
    for (let i = 0; i < rooms; i++) {
      const rw = 2 + rnd(2), rh = 2 + rnd(2), spots = [];
      for (let y = 1; y + rh - 1 <= h; y++) for (let x = 1; x + rw - 1 <= w; x++) {
        const cells = [];
        for (let dy = 0; dy < rh; dy++) for (let dx = 0; dx < rw; dx++) cells.push(key(x + dx, y + dy));
        const overlap = cells.filter(k => free.has(k)).length;
        if (overlap > 0 && overlap < cells.length && cells.length - overlap <= 4) spots.push(cells);
      }
      if (spots.length) for (const k of pick(spots)) free.add(k);
    }
    const walls = new Set();
    for (let y = 1; y <= h; y++) for (let x = 1; x <= w; x++) if (!free.has(key(x, y))) walls.add(key(x, y));
    return walls;
  }

  const randomWallStyle = (w, h) => w < 6 || h < 6 ? 'clumps' : weighted({ clumps: 40, rooms: 35, organic: 20, maze: 5 });
  const wStyle = (w, h, style) => w < 6 || h < 6 ? 'clumps' : ['clumps', 'rooms', 'organic', 'maze'].includes(style) ? style : randomWallStyle(w, h);
  function makeWalls(w, h, style) {
    if (w < 6 || h < 6 || style === 'clumps') return makeClumpWalls(w, h);
    if (style === 'rooms') return makeRoomWalls(w, h);
    if (style === 'organic') return makeOrganicWalls(w, h);
    return makeMazeWalls(w, h);
  }

  function floorCells(w, h, walls) {
    const cells = [];
    for (let y = 1; y <= h; y++) for (let x = 1; x <= w; x++) if (!walls.has(key(x, y))) cells.push({ x, y });
    return cells;
  }

  function connected(cells, walls) {
    if (!cells.length) return false;
    const free = new Set(cells.map(c => key(c.x, c.y))), seen = new Set([key(cells[0].x, cells[0].y)]), stack = [cells[0]];
    while (stack.length) {
      const c = stack.pop();
      for (const d of DIRS) { const k = key(c.x + DX[d], c.y + DY[d]); if (free.has(k) && !seen.has(k)) { seen.add(k); stack.push({ x: c.x + DX[d], y: c.y + DY[d] }); } }
    }
    return seen.size === cells.length;
  }

  const wallList = walls => [...walls].map(k => { const [x, y] = k.split(',').map(Number); return { x, y }; });
  const BALLS = 4; // always 4 balls, all of different colors
  const MOVES_PER_BALL = [4, 8], MIN_MOVES = 2, STOPPER_BIAS = 8; // the shared move quota is one draw from this range per ball; moves every ball makes at least; weight of a move that ends against another ball

  /** Static elements on distinct free floor cells (a profile that does not fit is cut down). Goals and balls come later on cells without elements. */
  function place(w, h, walls, floor, profile) {
    const taken = new Set(), out = { arrows: [], teleports: [], tunnels: [], gates: [], switches: [], taken };
    const free = () => floor.filter(c => !taken.has(key(c.x, c.y)));
    const room = () => floor.length - taken.size > 3 * BALLS + 2;
    const blocked = (x, y) => x < 1 || x > w || y < 1 || y > h || walls.has(key(x, y));
    const grab = (cells) => { const c = pick(cells); taken.add(key(c.x, c.y)); return c; };

    // Tunnels: an opening is a floor cell plus the side that faces a wall cell or the board edge (one opening per wall cell).
    const openings = [];
    for (const c of floor) for (const s of DIRS) {
      const nx = c.x + DX[s], ny = c.y + DY[s];
      if (nx < 1 || nx > w || ny < 1 || ny > h) openings.push({ x: c.x, y: c.y, side: s, wall: null });
      else if (walls.has(key(nx, ny))) openings.push({ x: c.x, y: c.y, side: s, wall: key(nx, ny) });
    }
    const gapWalls = new Set(), gapKeys = new Set(), gapKey = o => `${o.x},${o.y},${o.side}`;
    for (let i = 0; i < profile.tunnels; i++) {
      const avail = openings.filter(o => !(o.wall && gapWalls.has(o.wall)) && !gapKeys.has(gapKey(o)));
      if (avail.length < 2) break;
      const a = pick(avail), relation = weighted(TUNNEL_GEOMETRY), horizontal = a.side === 'l' || a.side === 'r';
      const distinct = b => !(b.x === a.x && b.y === a.y) && !(b.wall && b.wall === a.wall);
      const fits = b => relation === 'perpendicular' ? b.side !== a.side && b.side !== OPP[a.side]
        : relation === 'same' ? b.side === a.side
        : b.side === OPP[a.side] && (horizontal ? a.y === b.y : a.x === b.x) === (relation === 'aligned');
      const near = avail.filter(b => distinct(b) && fits(b)), pool = near.length ? near : avail.filter(distinct);
      if (!pool.length) continue;
      const b = pick(pool);
      for (const o of [a, b]) { if (o.wall) gapWalls.add(o.wall); gapKeys.add(gapKey(o)); }
      out.tunnels.push({ a: { x: a.x, y: a.y, side: a.side }, b: { x: b.x, y: b.y, side: b.side } });
    }

    // Teleports: pair endpoints at least 3 cells apart.
    const plan = profile.teleports ? teleportPlan(profile.teleports) : [], byFamily = {};
    for (const e of plan) (byFamily[e.family] = byFamily[e.family] || []).push(e);
    for (const members of Object.values(byFamily)) {
      // Never truncate a teleport family: partial pairs/hubs can be invalid.
      if (floor.length - taken.size - members.length < 3 * BALLS + 2) continue;
      const cells = [];
      for (const e of members) {
        const far = free().filter(c => cells.every(o => Math.abs(o.x - c.x) + Math.abs(o.y - c.y) >= 3)), c = grab(far.length ? far : free());
        cells.push(c); out.teleports.push({ id: `T${out.teleports.length + 1}`, color: e.color, x: c.x, y: c.y, active: true });
      }
    }

    // Gates (preferably in doorways) and the switches that control them; each group has its own list, so lists are disjoint.
    const door = c => (blocked(c.x - 1, c.y) && blocked(c.x + 1, c.y)) || (blocked(c.x, c.y - 1) && blocked(c.x, c.y + 1));
    const stops = c => DIRS.some(d => blocked(c.x + DX[d], c.y + DY[d]));
    for (const group of profile.groups) {
      const ids = [];
      for (let i = 0; i < group.size && room(); i++) {
        const apart = free().filter(c => !out.gates.some(g => Math.abs(g.x - c.x) + Math.abs(g.y - c.y) <= 1)); // no two gates side by side (a row of gates in a corridor is one gate)
        if (!apart.length) break;
        const doors = apart.filter(door), c = grab(Math.random() < 0.7 && doors.length ? doors : apart);
        const id = `G${out.gates.length + 1}`; ids.push(id);
        out.gates.push({ id, x: c.x, y: c.y, active: Math.random() < 0.5 });
      }
      if (!ids.length) continue;
      for (let i = 0; i < group.switches && room(); i++) {
        const cells = free(), nooks = cells.filter(stops), c = grab(nooks.length ? nooks : cells);
        out.switches.push({ id: `S${out.switches.length + 1}`, x: c.x, y: c.y, controls: ids.slice() });
      }
      if (!out.switches.some(s => s.controls[0] === ids[0])) out.gates.splice(out.gates.length - ids.length, ids.length); // no switch fitted: no gates either
    }

    // Fixed arrows: never pointing straight into a wall or the edge.
    for (let i = 0; i < profile.arrows && room(); i++) {
      const cells = free(), c = pick(cells), dirs = DIRS.filter(d => !blocked(c.x + DX[d], c.y + DY[d]));
      if (!dirs.length) continue;
      taken.add(key(c.x, c.y)); out.arrows.push({ x: c.x, y: c.y, direction: pick(dirs) });
    }
    return out;
  }

  // ---- Elements, their usage and removal (all judged by engine runs) ----
  const tunnelHasEnd = (t, e) => [t.a, t.b].some(o => o.x === e.x && o.y === e.y && o.side === e.side);
  const groupKey = sw => sw.controls.join(',');

  /** The removable elements of a validated board. `keys`: what must be seen used (gates: the group must be both pressed and relevant);
   *  `mark`: the key a counterfactual difference earns; `alt(pre, board)`: variants of the move's situation without the element; `strip(board)`: the board without it. */
  function elementsOf(board) {
    const list = [], n = { R: 0, G: 0, B: 0, Y: 0, '*': 0 };
    for (const t of board.teleports || []) n[t.color]++;
    const family = t => t.color === '*' ? (n['*'] === 2 ? '*' : 'hub') : n[t.color] === 2 ? t.color : 'hub';
    for (const a of board.arrows || []) {
      const same = o => o.x === a.x && o.y === a.y, k = `A${a.x},${a.y}`;
      const variant = { ...board, arrows: board.arrows.filter(o => !same(o)) };
      list.push({ keys: [k], mark: k, alt: pre => [{ pre, board: variant }], strip: b => ({ ...b, arrows: b.arrows.filter(o => !same(o)) }) });
    }
    for (const t of board.tunnels || []) {
      const k = `N${t.a.x},${t.a.y},${t.a.side}`;
      const variant = { ...board, tunnels: board.tunnels.filter(o => !tunnelHasEnd(o, t.a)) };
      list.push({ keys: [k], mark: k, alt: pre => [{ pre, board: variant }], strip: b => ({ ...b, tunnels: (b.tunnels || []).filter(o => !tunnelHasEnd(o, t.a)) }) });
    }
    const families = {};
    for (const t of board.teleports || []) (families[family(t)] = families[family(t)] || []).push(t);
    for (const [name, ends] of Object.entries(families)) {
      const k = `T${name}`, without = (b, list) => ({ ...b, teleports: b.teleports.filter(o => !list.some(e => e.x === o.x && e.y === o.y)) });
      const variants = ends.map(e => without(board, [e]));
      list.push({ keys: [k], mark: k, alt: pre => variants.map(v => ({ pre, board: v })), strip: b => without({ teleports: [], ...b }, ends) });
    }
    const groups = {};
    for (const sw of board.switches || []) (groups[groupKey(sw)] = groups[groupKey(sw)] || []).push(sw);
    for (const [controls, switches] of Object.entries(groups)) {
      const gates = (board.gates || []).filter(g => switches[0].controls.includes(g.id)).map(g => g.id);
      if (!gates.length) continue;
      const gateKeys = gates.map(id => `G${id}`), pressKey = `P${controls}`;
      list.push({
        keys: [pressKey, ...gateKeys], ok: used => used.has(pressKey) && gateKeys.some(k => used.has(k)), // a group is meaningful if it is pressed and at least one of its gates mattered
        alt: pre => gates.map(id => ({ pre: { ...pre, gateActive: { ...pre.gateActive, [id]: !pre.gateActive[id] } }, board, mark: `G${id}` })),
        strip: b => ({ ...b, gates: b.gates.filter(g => !gates.includes(g.id)), switches: b.switches.filter(s => groupKey(s) !== controls) }),
        trim: (used, budget) => b => { // a meaningful group loses its gates that nothing needed, except a few: unneeded gates may stay as long as they are not the majority
          const gone = shuffled(gates.filter(id => !used.has(`G${id}`))).filter(() => budget.left-- <= 0);
          return gone.length ? { ...b, gates: b.gates.filter(g => !gone.includes(g.id)), switches: b.switches.map(sw => groupKey(sw) === controls ? { ...sw, controls: sw.controls.filter(id => !gone.includes(id)) } : sw) } : b;
        },
      });
    }
    return list;
  }

  const endOf = (result, id) => { const b = result.state.balls.find(o => o.id === id); return `${b.x},${b.y}`; }; // where the ball ended (not whether it docked: the goals of a variant board may differ)

  /** Keys of the elements the move (ball `id`, direction `d`, from state `pre`, giving `result`) uses: running the same move without the element ends elsewhere. */
  function usedBy(pre, board, id, d, result, elements) {
    const used = new Set(), expected = endOf(result, id);
    for (const el of elements) {
      for (const v of el.alt(pre, board)) {
        const r = move(v.pre, v.board, id, d);
        if (r.kind !== 'ok' || endOf(r, id) !== expected) { used.add(v.mark || el.mark); if (!v.mark) break; }
      }
    }
    const ball = result.state.balls.find(b => b.id === id), sw = (board.switches || []).find(s => s.x === ball.x && s.y === ball.y);
    if (sw && (board.gates || []).some(g => result.state.gateActive[g.id] !== pre.gateActive[g.id])) used.add(`P${groupKey(sw)}`);
    return used;
  }

  /** Replays a text route on a board and returns every element key some move used. */
  function routeUsage(board, route) {
    const valid = Core.validateBoard(board), elements = elementsOf(valid), used = new Set(), resolve = Core.createResolver();
    let state = Core.createInitialState(valid);
    for (const t of Core.parseSolution(route)) {
      const id = resolve(state, t), m = Core.applyMove(state, valid, id, t.direction, t.choices);
      if (m.kind !== 'ok') return null;
      for (const k of usedBy(state, valid, id, t.direction, m, elements)) used.add(k);
      state = m.state;
    }
    return used;
  }
  const kindOfKey = k => ({ A: 'arrows', N: 'tunnels', T: 'teleports', G: 'gates', P: 'gates' })[k[0]];
  /** True if a mechanic kind that the board has would vanish altogether: none of its elements is fully used. Such a board is rejected, so the mechanics drawn from the catalog rates are the ones that end up on boards. */
  const lostKind = (elements, used) => {
    const kinds = {};
    for (const el of elements) { const kind = kindOfKey(el.keys[0]); kinds[kind] = kinds[kind] || okOf(el, used); }
    return Object.values(kinds).some(ok => !ok);
  };
  const okOf = (el, used) => el.ok ? el.ok(used) : el.keys.every(k => used.has(k));
  /** The board without the elements the route did not use (a gate group that is used keeps its needed gates and at most as many unneeded ones). */
  const prune = (board, elements, used) => {
    const budget = { left: [...used].filter(k => k[0] === 'G').length }; // unneeded gates that may stay: at most as many as the needed ones
    return elements.reduce((b, el) => okOf(el, used) ? (el.trim ? el.trim(used, budget)(b) : b) : el.strip(b), board);
  };

  // One wall layout, several tries at elements, starting cells and walks.
  function attempt(w, h, profile, until, style) {
    const walls = makeWalls(w, h, style), floor = floorCells(w, h, walls);
    if (floor.length < 3 * BALLS + 4 || !connected(floor, walls)) return null;
    for (let tries = 0; tries < 6 && Date.now() < until; tries++) { const result = walk(w, h, walls, floor, profile, until); if (result) return result; }
    return null;
  }

  /**
   * Forward construction. The balls start on random cells; the walk makes random forward moves (always legal, judged by the engine) and ends, once a shared
   * move quota is met, when every ball stands on a cell without an element and every element group is meaningful (every ball has made at least MIN_MOVES moves).
   * Those cells become the goals: all balls dock at the end, and ordinary goal cells are never revisited, so no goal is an earlier stop of its ball. Moves are
   * weighted towards ending against another ball (counterfactual engine run without that ball) and towards using a not-yet-used element; after the quota a
   * closing phase steers balls that are not on a possible goal towards one. Among eligible snapshots, prefer stopper interactions and some wall-only slide distance. The walk's prefix to that snapshot is the route.
   */
  // Minimum slides in the wall-only geometry with arbitrary stops. This is a
  // cheap construction preference, NOT an admissible bound on boards with portals.
  function turnDistances(w, h, walls, start) {
    const dist = new Map([[key(start.x, start.y), 0]]), queue = [start];
    for (let i = 0; i < queue.length; i++) {
      const c = queue[i], next = dist.get(key(c.x, c.y)) + 1;
      for (const d of DIRS) for (let x = c.x + DX[d], y = c.y + DY[d]; x >= 1 && x <= w && y >= 1 && y <= h && !walls.has(key(x, y)); x += DX[d], y += DY[d]) {
        const k = key(x, y);
        if (!dist.has(k)) { dist.set(k, next); queue.push({ x, y }); }
      }
    }
    return dist;
  }

  function walk(w, h, walls, floor, profile, until = Infinity) {
    const n = BALLS, placed = place(w, h, walls, floor, profile);
    const free = shuffled(floor.filter(c => !placed.taken.has(key(c.x, c.y))));
    if (free.length < 2 * n) return null;
    const colors = shuffled(COLORS).slice(0, n), starts = free.slice(0, n), dummy = free.slice(n, 2 * n); // dummy goals only make the board valid; the real goals appear as balls dock
    const features = { arrows: placed.arrows, gates: placed.gates, switches: placed.switches, teleports: placed.teleports, tunnels: placed.tunnels, hexes: [] };
    const valid = Core.validateBoard({ width: w, height: h, walls: wallList(walls), balls: colors.map((color, i) => ({ color, ...starts[i] })), goals: colors.map((color, i) => ({ color, ...dummy[i] })), ...features });
    const elements = elementsOf(valid), required = elements.flatMap(el => el.keys), used = new Set();
    const switchCells = new Set(valid.switches.map(sw => key(sw.x, sw.y))), openings = new Set((placed.tunnels || []).flatMap(t => [t.a, t.b].map(o => key(o.x, o.y))));
    let board = { ...valid, goals: [] }, state = Core.createInitialState(valid);
    const ids = state.balls.map(b => b.id), stops = Object.fromEntries(state.balls.map(b => [b.id, new Set([key(b.x, b.y)])]));
    const made = Object.fromEntries(ids.map(id => [id, 0])), route = [], cap = 70;
    let total = 0; // one move quota shared by all balls (the sum of one draw per ball)
    const quota = w * h < 48 || h < 6 || w < 6 ? [4, 7] : MOVES_PER_BALL;
    const minRoute = 16;
    for (let i = 0; i < n; i++) total += quota[0] + rnd(quota[1] - quota[0] + 1);
    // Goals never sit on cells with elements. Ordinary goal cells are never revisited, so a clean cell is also one the ball has not stopped on before (the real game would have docked it there).
    const clean = b => !placed.taken.has(key(b.x, b.y)) && !openings.has(key(b.x, b.y));
    const quotaMet = () => route.length >= total && state.balls.every(b => made[b.id] >= MIN_MOVES);
    const distance = Object.fromEntries(state.balls.map(b => [b.id, turnDistances(w, h, walls, b)]));
    const atDistance = b => distance[b.id].get(key(b.x, b.y)) || 0;
    const geometryScore = s => s.balls.reduce((n, b) => n + atDistance(b), 0);
    const signature = s => s.balls.map(b => key(b.x, b.y)).join(';') + '|' + Object.values(s.gateActive).map(Number).join('');
    const seen = new Set([signature(state)]);
    let snap = null, finished = false, supportMoves = 0;
    for (let k = 0; k < cap && Date.now() < until; k++) {
      const enough = state.balls.every(b => made[b.id] >= MIN_MOVES);
      if (enough && route.length >= Math.min(minRoute, total) && state.balls.every(clean) && !lostKind(elements, used)) {
        const value = 0.5 * geometryScore(state) + 0.7 * supportMoves + 0.10 * route.length;
        if (!snap || value > snap.value) snap = { len: route.length, state, used: new Set(used), value };
        if (quotaMet() && (elements.every(el => okOf(el, used)) || k >= cap - 15)) { finished = true; break; }
      }
      let cands = [];
      for (const ball of state.balls) {
        for (const d of DIRS) {
          const r = move(state, board, ball.id, d);
          if (r.kind !== 'ok') continue;
          const e = r.state.balls.find(b => b.id === ball.id);
          // A switch can never become a goal. Repeated successful presses are useful
          // (e.g. alternating gates), but don't permit an exact state cycle.
          if (stops[ball.id].has(key(e.x, e.y)) && !(switchCells.has(key(e.x, e.y)) &&
              (board.gates || []).some(g => state.gateActive[g.id] !== r.state.gateActive[g.id]))) continue;
          if (seen.has(signature(r.state))) continue;
          cands.push({ id: ball.id, d, result: r, end: e });
        }
      }
      if (!cands.length) break;
      const young = cands.filter(c => made[c.id] < MIN_MOVES); // every ball makes at least MIN_MOVES moves before the others carry on
      if (young.length) cands = young;
      const unused = required.filter(r => !used.has(r));
      const weights = cands.map(c => {
        let stoppers = 0;
        for (const o of state.balls) if (o.id !== c.id) { // would the move end elsewhere without ball o?
          const alone = move({ ...state, balls: state.balls.filter(b => b.id !== o.id) }, board, c.id, c.d);
          if (alone.kind !== 'ok' || endOf(alone, c.id) !== `${c.end.x},${c.end.y}`) stoppers++;
        }
        c.stoppers = stoppers;
        c.uses = unused.length ? usedBy(state, board, c.id, c.d, c.result, elements) : new Set();
        const fresh = [...c.uses].filter(u => !used.has(u)).length;
        const progress = atDistance(c.end) - atDistance(state.balls.find(b => b.id === c.id));
        return (1 + STOPPER_BIAS * stoppers + 8 * fresh + (switchCells.has(key(c.end.x, c.end.y)) && unused.some(u => u[0] === 'P') ? 3 : 0)) * Math.pow(1.25, Math.max(-2, Math.min(2, progress)));
      });
      if (quotaMet()) cands.forEach((c, i) => { weights[i] *= clean(state.balls.find(o => o.id === c.id)) ? 0.2 : clean(c.end) ? 10 : 1; }); // closing phase: leave balls on possible goals alone, steer the others onto one
      let r = Math.random() * weights.reduce((a, b) => a + b, 0), at = weights.findIndex(v => (r -= v) < 0);
      const step = cands[at < 0 ? cands.length - 1 : at];
      for (const u of step.uses) used.add(u); // (only computed while something is unused; afterwards there is nothing left to learn)
      if (step.stoppers) supportMoves++;
      state = step.result.state; seen.add(signature(state)); route.push({ id: step.id, d: step.d });
      stops[step.id].add(key(step.end.x, step.end.y)); made[step.id]++;
    }
    if (snap) { route.length = snap.len; state = snap.state; used.clear(); for (const u of snap.used) used.add(u); finished = true; } // fall back to the last viable final position
    if (!finished) return null;
    const goals = state.balls.map(b => ({ color: b.color, x: b.x, y: b.y })); // every ball docks where it ends
    if (lostKind(elements, used)) return null;
    const start = valid.balls.map(b => ({ color: b.color, x: b.x, y: b.y }));
    const wallColor = [undefined, 'R', 'G'][Math.floor(Math.random() * 3)];
    let draft = { id: 'generated', title: 'Random', ...(wallColor ? { wallColor } : {}), width: w, height: h, walls: wallList(walls), balls: start, goals, arrows: valid.arrows.map(a => ({ ...a })), gates: valid.gates.map(g => ({ id: g.id, x: g.x, y: g.y, active: g.active })), switches: valid.switches.map(sw => ({ id: sw.id, x: sw.x, y: sw.y, controls: sw.controls.slice() })), teleports: valid.teleports.map(t => ({ id: t.id, color: t.color, x: t.x, y: t.y, active: t.active })), tunnels: (valid.tunnels || []).map(t => ({ a: { ...t.a }, b: { ...t.b } })), hexes: [] };
    draft = prune(draft, elements, used);
    let final;
    try { final = Core.validateBoard(draft); } catch { return null; }
    let replay = Core.createInitialState(final);
    if (replay.balls.some(b => b.locked)) return null;
    const records = [];
    for (const m of route) {
      const r = Core.applyMove(replay, final, m.id, m.d);
      if (r.kind !== 'ok') return null;
      replay = r.state; records.push(r.record);
    }
    if (!Core.isComplete(replay)) return null;
    return { board: draft, route: Core.formatSolution(records), moves: route.length };
  }

  // The walk's own route is only one valid route. With a solver the board is kept only if the solver proves a route optimal and that route
  // is at least `minMoves` long; the proven route is what the board carries.
  /** The board with canonical ids (G1.., S1.., T1.. in cell order, as a K4 round trip gives them): placement order and pruning leave shuffled ids and gaps. */
  const canonical = board => {
    const { id, title, wallColor } = board, again = Codec.decodeBoard(Codec.encodeBoard(Core.validateBoard(board)));
    return { ...again, id, title, ...(wallColor ? { wallColor } : {}) };
  };
  const pause = () => new Promise(resolve => setTimeout(resolve, 0)); // lets the page repaint ("Generating...") between heavy steps

  function replays(board, route) {
    try {
      const valid = Core.validateBoard(board);
      let state = Core.createInitialState(valid);
      const resolve = Core.createResolver();
      for (const t of Core.parseSolution(route)) {
        const m = Core.applyMove(state, valid, resolve(state, t), t.direction, t.choices);
        if (m.kind !== 'ok') return false;
        state = m.state;
      }
      return Core.isComplete(state);
    } catch { return false; }
  }

  /** One walk-built candidate of the given size (no solver involved), or null if none was found in 1000 attempts (very small boards) or before
   *  `until` (a Date.now() value). A profile that keeps failing (too many elements for the board) is replaced after 24 wall layouts. */
  function candidate(width, height, until = Infinity, wallStyle = randomWallStyle(width, height)) {
    let profile = makeProfile(width, height); // retain the profile across layouts, but don't spend the entire short budget on an infeasible profile
    for (let attempts = 1; attempts <= 1000 && Date.now() < until; attempts++) {
      if (attempts % 24 === 0) profile = makeProfile(width, height);
      const result = attempt(width, height, profile, until, wallStyle);
      if (result) return { ...result, attempts, wallStyle };
    }
    return null;
  }

  /** Mechanics present on a board, e.g. ['arrows', 'gates'] (for statistics). */
  const kindsOf = board => [['arrows', 'arrows'], ['teleports', 'teleports'], ['tunnels', 'tunnels'], ['gates', 'gates']].filter(([k]) => (board[k] || []).length).map(([, name]) => name);

  /** Replay features for generated boards (four distinct colors, static arrows/teleports, no hexes).
   * Relax each ball to arbitrary stops along its engine traces, with open gates and no other balls.
   * The gap to OPT includes stop feasibility, switches and ball interactions, not just cooperation.
   */
  function difficulty(board, route, exactDensity = null) {
    const b = Core.validateBoard(board), initial = Core.createInitialState(b), relaxed = { ...b, goals: [] };
    const gateActive = Object.fromEntries(b.gates.map(g => [g.id, false]));
    let lower = 0;
    for (const ball of initial.balls) {
      const goal = b.goals.find(g => g.color === ball.color), target = key(goal.x, goal.y);
      const queue = [ball], dist = new Map([[key(ball.x, ball.y), 0]]);
      for (let i = 0; i < queue.length && !dist.has(target); i++) {
        const p = queue[i], n = dist.get(key(p.x, p.y)) + 1;
        for (const d of DIRS) {
          const r = move({ ...initial, balls: [{ ...ball, x: p.x, y: p.y, locked: false }], gateActive }, relaxed, ball.id, d);
          for (const q of (r.path || []).slice(1)) {
            const k = key(q.x, q.y);
            if (!dist.has(k)) { dist.set(k, n); queue.push(q); }
          }
        }
      }
      if (!dist.has(target)) throw Error('Generated goal unreachable in relaxation');
      lower += dist.get(target);
    }
    const tokens = Core.parseSolution(route), resolve = Core.createResolver(), M = tokens.length;
    let state = initial, legal = 0, mobile = 0, groups = 0, last = null;
    const signature = s => s.balls.map(p => key(p.x, p.y)).join(';') + '|' + Object.values(s.gateActive).map(Number).join('');
    for (const t of tokens) {
      const id = resolve(state, t), actual = move(state, b, id, t.direction);
      if (actual.kind !== 'ok') throw Error('Difficulty route does not replay');
      const next = new Set();
      for (const p of state.balls) if (!p.locked) for (const d of DIRS) {
        const r = move(state, b, p.id, d);
        if (r.kind === 'ok') next.add(signature(r.state));
      }
      legal += next.size;
      const alone = move({ ...state, balls: state.balls.filter(p => p.id === id || p.locked) }, b, id, t.direction);
      if (alone.kind !== 'ok' || endOf(alone, id) !== endOf(actual, id)) mobile++;
      if (id !== last) groups++;
      last = id; state = actual.state;
    }
    if (!Core.isComplete(state) || !M || lower > M) throw Error('Invalid generated difficulty route');
    const interaction = (M - lower) / M, mobileDensity = mobile / M, meanLegal = legal / M, groupDensity = groups / M;
    // Compatibility estimate fitted on 157 standard-sized four-ball, nonrotating catalog puzzles.
    // The exact optimal-route graph value, when available, always takes precedence.
    const estimated = Math.max(0, 0.698 + 0.144 * meanLegal + 0.384 * mobileDensity + 0.287 * interaction + 0.443 * groupDensity);
    const exact = Number.isFinite(exactDensity) && exactDensity >= 0;
    const density = exact ? exactDensity : estimated;
    return { density, exact, estimated, relaxed: lower, interaction, mobileDensity, meanLegal, groups, groupDensity,
      score: density * Math.sqrt(M) };
  }

  /**
   * A random board. `width`/`height` omitted: the size is drawn like the catalog's (SIZES); given sizes below 3 x 3 resolve to null.
   * Without `solve`: the first walk-built candidate, carrying the walk's route (not necessarily shortest).
   * With `solve(code, {seconds}) -> Promise<solver result>` (the app passes KunSolver.solve): candidates are solved one after another until one has
   * a replay-verified OPTIMAL route meeting the minimum length and decision-density targets, or the time budget runs out. Rank by density * sqrt(moves)
   * with a small interaction preference. Re-solve after pruning and keep the better candidate. If the target is missed, return the best certified fallback
   * (short: true). Group optimization is enabled throughout; retry on the selected board if its minimum group count was not certified.
   * If no board is certified, return {failed: true}; report solverError when every solve throws.
   */
  async function generate({ width = null, height = null, solve = null, seconds = 4.5, minMoves = 12, minDensity = 2, perSolve = 1, now = () => Date.now(), wallStyle = null } = {}) {
    if (width == null || height == null) ({ width, height } = randomSize()); // one size per call, drawn like the catalog's (area 48-100, height >= 6)
    if (width < 3 || height < 3) return null;
    // Draw the family once per call, rather than letting the easiest-to-solve family dominate.
    wallStyle = wStyle(width, height, wallStyle);
    await pause();
    if (!solve) { const c = candidate(width, height, Infinity, wallStyle); return c && { ...c, board: canonical(c.board) }; }
    const deadline = now() + seconds * 1000;
    const searchDeadline = deadline - Math.min(900, seconds * 1000 / 4);
    let best = null, tried = 0, solverError = null, solved = 0;
    const run = async (board, final = false) => {
      const code = Codec.encodeBoard(Core.validateBoard(board));
      const remaining = ((final ? deadline : searchDeadline) - now()) / 1000;
      if (remaining <= 0.05) return null; // solver interprets zero seconds as unlimited
      const r = await solve(code, { seconds: final ? remaining : Math.min(perSolve, remaining), difficulty: true });
      return r && r.hasSolution && r.status === 'OPTIMAL' && replays(board, r.solution) && Core.parseSolution(r.solution).length === r.moves ? r : null;
    };
    // Be conservative when the old bundle or a capped graph supplies only an estimate.
    const effectiveDensity = c => c.metrics.density - (c.metrics.exact ? 0 : 0.12);
    const qualifies = c => !c.groupUncertified && c.moves >= minMoves && effectiveDensity(c) >= minDensity;
    // Below the density target, penalize low-density traversal instead of letting
    // sheer length win the fallback ranking. Above target use the balanced score.
    const rank = c => {
      const d = Math.max(0, effectiveDensity(c)), penalty = minDensity > 0 ? Math.min(1, d / minDensity) ** 2 : 1;
      return (d + 0.20 * c.metrics.interaction + 0.20 * c.metrics.mobileDensity) * Math.sqrt(c.moves) * penalty;
    };
    const better = (a, b) => !b || (qualifies(a) !== qualifies(b) ? qualifies(a) :
      (a.moves >= minMoves) !== (b.moves >= minMoves) ? a.moves >= minMoves :
      a.groupUncertified !== b.groupUncertified ? !a.groupUncertified : rank(a) > rank(b));
    const assess = (board, r) => {
      const used = routeUsage(board, r.solution), elements = elementsOf(Core.validateBoard(board));
      if (!used || lostKind(elements, used)) return null;
      return { board, route: r.solution, moves: r.moves, metrics: difficulty(board, r.solution, r.decisionDensity),
        groupsOptimal: r.groupsOptimal === true, groupUncertified: r.groupsOptimal === false, used, elements };
    };
    while (now() < searchDeadline - 150) {
      if (best && qualifies(best) && now() >= searchDeadline - 1800) break;
      const cand = candidate(width, height, Date.now() + Math.max(0, searchDeadline - now() - 100), wallStyle);
      if (!cand) break;
      tried++;
      // Construction length is an upper bound on OPT, but not on difficulty.
      if (best && best.moves >= minMoves && cand.moves < minMoves) { await pause(); continue; }
      try {
        const r = await run(cand.board); solved++;
        let c = r && assess(cand.board, r);
        if (!c || !better(c, best)) { await pause(); continue; }
        const slim = prune(c.board, c.elements, c.used);
        if (JSON.stringify(slim) !== JSON.stringify(c.board) && now() < searchDeadline - 150) {
          try {
            const r2 = await run(slim), c2 = r2 && assess(slim, r2);
            if (c2 && !better(c, c2)) c = c2;
          } catch { /* keep the verified unpruned board */ }
        }
        best = c; solverError = null;
        // Give the soft interaction preferences a brief chance without making them hard filters.
        if (qualifies(best) && (best.metrics.interaction >= 0.30 || best.metrics.mobileDensity >= 0.25 || now() >= searchDeadline - 1800)) break;
      } catch (e) { solverError = e; }
      await pause();
    }
    if (best) {
      best.board = canonical(best.board);
      // A full graph certifies minimum groups too. Older bundles and capped graph
      // passes may only return a move-optimal route; retry with remaining time.
      if (!best.groupsOptimal || !best.metrics.exact) try {
        const r = await run(best.board, true), c = r && assess(best.board, r);
        if (c && c.moves === best.moves && c.metrics.groups <= best.metrics.groups) best = c;
      } catch { /* retain the certified move-optimal route */ }
      const { board, route, moves, metrics, groupsOptimal } = best;
      return { board: { ...board, solution: route, optimal: true }, route, moves, metrics, groupsOptimal, tried, wallStyle,
        ...(!qualifies(best) ? { short: true } : {}) };
    }
    return { failed: true, tried, wallStyle, solverError: solved === 0 ? solverError : null };
  }

  return { generate, candidate, kindsOf, randomSize, routeUsage, elementsOf, difficulty };
})();
if (typeof module !== 'undefined') module.exports = Generator;
