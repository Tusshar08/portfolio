(function () {
  "use strict";

  const { ASCON_IV, asconTrace, avlInsert } = window.Algorithms;
  const $ = (id) => document.getElementById(id);
  const css = getComputedStyle(document.documentElement);
  const color = (name) => css.getPropertyValue(name).trim();
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

  // Match a canvas to its CSS size at the screen's pixel density.
  function fit(canvas, width, height) {
    const ratio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    return ctx;
  }

  // Shared with demos.js
  window.Site = { $, color, reduced, lerp, clamp, fit };

  /* ---------- Menu: mark the section on screen ---------- */
  (function menu() {
    const links = [...document.querySelectorAll('.nav a[href^="#"]')];
    const starts = links.map((a) => $(a.hash.slice(1)));
    function update() {
      let i = starts.findLastIndex((s) => s.getBoundingClientRect().top <= innerHeight * 0.4);
      if (innerHeight + scrollY >= document.documentElement.scrollHeight - 4) i = links.length - 1;
      links.forEach((a, n) => (n === i ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current")));
    }
    addEventListener("scroll", update, { passive: true });
    addEventListener("resize", update);
    update();
  })();

  /* ---------- Projects: one open at a time. The address bar decides which ---------- */
  (function projects() {
    const links = [...$("picker").querySelectorAll("a")];
    const demos = links.map((a) => $(a.hash.slice(1)));
    const name = (i) => links[i].firstElementChild.textContent;
    const pager = $("pager");

    function open(i) {
      demos.forEach((demo, n) => { demo.hidden = n !== i; });
      links.forEach((a, n) => (n === i ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current")));
      const back = (i + links.length - 1) % links.length, next = (i + 1) % links.length;
      $("pager-back").href = links[back].hash;
      $("pager-back").textContent = `Previous: ${name(back)}`;
      $("pager-next").href = links[next].hash;
      $("pager-next").textContent = `Next: ${name(next)}`;
      dispatchEvent(new Event("resize")); // demos measure themselves once visible
    }

    function follow() {
      const i = demos.findIndex((demo) => `#${demo.id}` === location.hash);
      if (i < 0) return;
      open(i);
      demos[i].tabIndex = -1;
      demos[i].focus({ preventScroll: true });
      demos[i].scrollIntoView();
    }

    pager.hidden = false;
    open(0);
    addEventListener("hashchange", follow);
    // Picking the project that is already open leaves the address alone, so scroll anyway.
    document.addEventListener("click", (event) => {
      const link = event.target.closest?.('a[href^="#"]');
      if (link && link.hash === location.hash) follow();
    });
    addEventListener("load", follow);
  })();

  /* ---------- Ascon state ---------- */
  (function bits() {
    const canvas = $("bits");
    const ROUNDS = 12, ROUND_MS = 170;
    const gold = color("--gold"), trace = color("--trace"), pale = color("--pale");

    const random = crypto.getRandomValues(new BigUint64Array(4));
    const base = [ASCON_IV, ...random];
    const baseTrace = asconTrace(base, ROUNDS);

    const level = new Float32Array(320); // drawn size of each bit, 0 to 1
    let target = new Uint8Array(320);
    let ctx, grid, frames = [], round = 0, roundAt = 0, hover = -1, running = false;

    function layout() {
      const { width, height } = canvas.getBoundingClientRect();
      // Pick the row length that gives the largest pads.
      let best = null;
      for (const cols of [16, 32, 64]) {
        const rows = 320 / cols;
        const pitch = Math.min(width / cols, height / rows);
        if (!best || pitch > best.pitch) best = { cols, rows, pitch };
      }
      grid = { ...best, stepX: width / best.cols, stepY: height / best.rows, width, height };
      ctx = fit(canvas, width, height);
      draw();
    }

    function draw() {
      const { cols, stepX, stepY, width, height } = grid;
      const radius = Math.min(stepX, stepY) * 0.42;
      ctx.clearRect(0, 0, width, height);
      for (let i = 0; i < 320; i++) {
        const x = ((i % cols) + 0.5) * stepX;
        const y = (Math.floor(i / cols) + 0.5) * stepY;
        const on = level[i];
        ctx.fillStyle = trace;
        ctx.beginPath();
        ctx.arc(x, y, radius * 0.36, 0, 7);
        ctx.fill();
        if (on > 0.01) {
          ctx.fillStyle = gold;
          ctx.beginPath();
          ctx.arc(x, y, radius * on, 0, 7);
          ctx.fill();
        }
        if (i === hover) {
          ctx.strokeStyle = pale;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(x, y, radius + 1, 0, 7);
          ctx.stroke();
        }
      }
    }

    function show(n) {
      round = n;
      target = frames[n];
      const count = target.reduce((a, b) => a + b, 0);
      $("round").textContent = `Round ${n} of ${ROUNDS}`;
      $("changed").textContent = `${count} of 320 bits changed`;
    }

    function tick(now) {
      if (round < ROUNDS && now - roundAt > (round === 0 ? 650 : ROUND_MS)) {
        roundAt = now;
        show(round + 1);
      }
      let moving = round < ROUNDS;
      for (let i = 0; i < 320; i++) {
        if (level[i] !== target[i]) {
          level[i] = lerp(level[i], target[i], 0.22);
          if (Math.abs(level[i] - target[i]) < 0.01) level[i] = target[i];
          moving = true;
        }
      }
      draw();
      running = moving;
      if (moving) requestAnimationFrame(tick);
    }

    // Bit i sits in word i / 64, most significant bit first.
    function flip(i) {
      const flipped = base.slice();
      flipped[i >> 6] ^= 1n << BigInt(63 - (i & 63));
      frames = asconTrace(flipped, ROUNDS).map((state, r) => {
        const changed = new Uint8Array(320);
        state.forEach((word, w) => {
          const diff = (word ^ baseTrace[r][w]).toString(2).padStart(64, "0");
          for (let b = 0; b < 64; b++) changed[w * 64 + b] = +diff[b];
        });
        return changed;
      });
      if (reduced.matches) {
        show(ROUNDS);
        level.set(target);
        draw();
        return;
      }
      show(0);
      level.set(target);
      roundAt = performance.now();
      if (!running) {
        running = true;
        requestAnimationFrame(tick);
      }
    }

    function bitAt(event) {
      const box = canvas.getBoundingClientRect();
      const col = clamp(Math.floor((event.clientX - box.left) / grid.stepX), 0, grid.cols - 1);
      const row = clamp(Math.floor((event.clientY - box.top) / grid.stepY), 0, grid.rows - 1);
      return row * grid.cols + col;
    }

    canvas.addEventListener("click", (e) => flip(bitAt(e)));
    canvas.addEventListener("pointermove", (e) => {
      if (e.pointerType !== "mouse") return;
      hover = bitAt(e);
      if (!running) draw();
    });
    canvas.addEventListener("pointerleave", () => {
      hover = -1;
      if (!running) draw();
    });
    $("flip").addEventListener("click", () => flip(Math.floor(Math.random() * 320)));

    layout();
    new ResizeObserver(layout).observe(canvas);
    flip(150);
  })();

  /* ---------- Persistent AVL tree ---------- */
  (function tree() {
    const NS = "http://www.w3.org/2000/svg";
    const FILES = ["main.c", "net.c", "tls.c", "auth.c", "cache.c", "disk.c", "queue.c", "pool.c", "http.c", "log.c", "ring.c"];
    const svg = $("tree-svg"), add = $("tree-add");

    const collect = (n, out = []) => {
      if (n) { collect(n.left, out); out.push(n); collect(n.right, out); }
      return out;
    };

    // Build all versions up front. Old roots stay valid because nodes are immutable.
    let root = null;
    const versions = FILES.map((file) => {
      const before = new Set(collect(root));
      const rotations = [];
      root = avlInsert(root, file, rotations);
      const nodes = collect(root);
      return { file, root, nodes, rotations, created: new Set(nodes.filter((n) => !before.has(n))) };
    });

    const edges = svg.appendChild(document.createElementNS(NS, "g"));
    const marks = svg.appendChild(document.createElementNS(NS, "g"));
    const parts = new Map(FILES.map((file) => {
      const line = edges.appendChild(document.createElementNS(NS, "line"));
      const group = marks.appendChild(document.createElementNS(NS, "g"));
      const circle = group.appendChild(document.createElementNS(NS, "circle"));
      const text = group.appendChild(document.createElementNS(NS, "text"));
      text.textContent = file;
      return [file, { line, group, circle, text, x: 0, y: 0, tx: 0, ty: 0, parent: null, visible: false }];
    }));

    let labelDepth = 0; // edges start below the parent's label
    let size = { width: 0, height: 0 }, step = -1, running = false;

    function place(snap) {
      const { root, nodes, created } = versions[step];
      const radius = size.width < 500 ? 11 : 17;
      labelDepth = radius + 26;
      const levels = 4, top = radius + 6;
      const gapY = (size.height - top - radius - 32) / (levels - 1);
      const order = new Map(nodes.map((n, i) => [n.name, i]));
      const seen = new Set();
      (function visit(n, depth, parent) {
        if (!n) return;
        const part = parts.get(n.name);
        seen.add(n.name);
        part.tx = ((order.get(n.name) + 0.5) / nodes.length) * size.width;
        part.ty = top + depth * gapY;
        part.parent = parent;
        if (!part.visible) {
          const from = parent ? parts.get(parent) : null;
          part.x = from && !snap ? from.x : part.tx;
          part.y = from && !snap ? from.y : part.ty;
          part.visible = true;
        }
        part.circle.setAttribute("r", radius);
        part.text.setAttribute("y", radius + 19);
        part.group.setAttribute("class", created.has(n) ? "new" : "");
        visit(n.left, depth + 1, n.name);
        visit(n.right, depth + 1, n.name);
      })(root, 0, null);
      for (const [name, part] of parts) {
        if (!seen.has(name)) part.visible = false;
        part.group.style.display = part.visible ? "" : "none";
        part.line.style.display = part.visible && part.parent ? "" : "none";
      }
      if (snap || reduced.matches) {
        for (const part of parts.values()) { part.x = part.tx; part.y = part.ty; }
        paint();
      } else if (!running) {
        running = true;
        requestAnimationFrame(move);
      }
    }

    function paint() {
      for (const part of parts.values()) {
        if (!part.visible) continue;
        part.group.setAttribute("transform", `translate(${part.x.toFixed(1)} ${part.y.toFixed(1)})`);
        if (part.parent) {
          const from = parts.get(part.parent);
          part.line.setAttribute("x1", from.x); part.line.setAttribute("y1", from.y + labelDepth);
          part.line.setAttribute("x2", part.x); part.line.setAttribute("y2", part.y);
        }
      }
    }

    function move() {
      let moving = false;
      for (const part of parts.values()) {
        if (!part.visible) continue;
        part.x = lerp(part.x, part.tx, 0.16);
        part.y = lerp(part.y, part.ty, 0.16);
        if (Math.hypot(part.x - part.tx, part.y - part.ty) > 0.3) moving = true;
        else { part.x = part.tx; part.y = part.ty; }
      }
      paint();
      running = moving;
      if (moving) requestAnimationFrame(move);
    }

    function go(next, snap) {
      if (next === step && !snap) return;
      step = next;
      const { file, nodes, created, rotations } = versions[step];
      const shared = nodes.length - created.size;
      $("tree-command").textContent = `ADD ${file}`;
      $("tree-step").textContent = `File ${step + 1} of ${FILES.length}`;
      $("tree-count").textContent = `${created.size} ${created.size === 1 ? "node" : "nodes"} created, ${shared} shared with the last version`;
      $("tree-rotation").textContent = rotations.length ? `Rebalanced with an ${rotations.join(", ")}` : "";
      add.textContent = step === FILES.length - 1 ? "Start again" : "Add the next file";
      place(snap);
    }

    function layout() {
      const box = svg.getBoundingClientRect();
      size = { width: box.width, height: box.height };
      svg.setAttribute("viewBox", `0 0 ${size.width} ${size.height}`);
      if (step >= 0) go(step, true);
    }

    layout();
    go(2, true); // start with three files so the tree is never a lone dot
    add.addEventListener("click", () => (step === FILES.length - 1 ? go(2, true) : go(step + 1)));
    new ResizeObserver(layout).observe(svg);
  })();

  /* ---------- Misprediction dots ---------- */
  (function dots() {
    const ink = color("--ink");
    const canvases = [...document.querySelectorAll("canvas[data-dots]")];

    function render(canvas, shown) {
      const total = +canvas.dataset.dots;
      const width = canvas.clientWidth;
      if (!width) return; // its project is closed
      const pitch = width < 500 ? 6 : 9;
      const cols = Math.floor(width / pitch);
      const height = Math.ceil(total / cols) * pitch;
      canvas.style.height = `${height}px`;
      const ctx = fit(canvas, width, height);
      ctx.fillStyle = ink;
      ctx.beginPath();
      for (let i = 0; i < Math.min(total, shown); i++) {
        const x = ((i % cols) + 0.5) * pitch, y = (Math.floor(i / cols) + 0.5) * pitch;
        ctx.moveTo(x + pitch * 0.36, y);
        ctx.arc(x, y, pitch * 0.36, 0, 7);
      }
      ctx.fill();
    }

    // All five fill at the same rate, so the worst predictor visibly keeps going.
    let shown = reduced.matches ? Infinity : 0;
    const renderAll = () => canvases.forEach((c) => render(c, shown));
    renderAll();
    addEventListener("resize", renderAll);

    if (shown === 0) {
      const seen = new IntersectionObserver((entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        seen.disconnect();
        const start = performance.now();
        requestAnimationFrame(function fill(now) {
          const t = clamp((now - start) / 1800, 0, 1);
          shown = t < 1 ? Math.ceil(2382 * t) : Infinity;
          renderAll();
          if (t < 1) requestAnimationFrame(fill);
        });
      }, { threshold: 0.15 });
      canvases.forEach((c) => seen.observe(c));
    }
  })();

  /* ---------- Load balancer ---------- */
  (function balancer() {
    const net = $("net"), canvas = $("net-canvas"), hub = $("hub");
    const gold = color("--gold"), trace = color("--trace"), pale = color("--pale");
    const PROBE_EVERY = 1.4, SPAWN_EVERY = 0.1, SPEED = 1.5; // seconds, and legs per second

    const backends = [4, 4, 4, 1].map((workers, i) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "backend";
      button.innerHTML = `<strong>Backend ${i + 1}</strong><span></span>`;
      button.addEventListener("click", () => toggle(backends[i]));
      $("backends").append(button);
      return { id: i + 1, workers, button, label: button.lastChild, alive: true, inRotation: true, inFlight: 0, queue: [], busy: [], x: 0, y: 0 };
    });

    let requests = [], served = 0, failed = 0;
    let sinceSpawn = 0, sinceProbe = 0, last = 0;
    let visible = false, paused = reduced.matches, looping = false;
    let ctx, size, client, center;

    const log = (text) => { $("net-log").textContent = text; };

    function toggle(backend) {
      backend.alive = !backend.alive;
      if (!backend.alive) {
        failed += backend.queue.length + backend.busy.length;
        backend.inFlight -= backend.queue.length + backend.busy.length;
        backend.queue = [];
        backend.busy = [];
        log(`Backend ${backend.id} killed. Waiting for the next health check.`);
      } else {
        log(`Backend ${backend.id} restarted. Waiting for the next health check.`);
      }
      if (paused) probe();
      label();
    }

    function probe() {
      for (const b of backends) {
        if (b.alive === b.inRotation) continue;
        b.inRotation = b.alive;
        const up = backends.filter((x) => x.inRotation).length;
        log(b.alive
          ? `Backend ${b.id} is back in rotation.`
          : up ? `Backend ${b.id} is out of rotation. Traffic now goes to the other ${up}.`
               : "Every backend is down. Restart one to serve requests again.");
      }
    }

    function label() {
      for (const b of backends) {
        const text = b.alive
          ? `${b.inFlight} in flight, ${b.workers} ${b.workers === 1 ? "worker" : "workers"}`
          : "Down. Click to restart";
        if (b.label.textContent !== text) b.label.textContent = text;
        b.button.classList.toggle("down", !b.alive);
        b.button.setAttribute("aria-label", `${b.alive ? "Kill" : "Restart"} backend ${b.id}`);
      }
      $("served").textContent = `${served.toLocaleString("en")} served`;
      $("failed").textContent = `${failed.toLocaleString("en")} failed`;
    }

    function update(dt) {
      sinceSpawn += dt;
      sinceProbe += dt;
      if (sinceProbe > PROBE_EVERY) { sinceProbe = 0; probe(); }
      const waiting = backends.reduce((n, b) => n + b.inFlight, 0);
      if (sinceSpawn > SPAWN_EVERY) {
        sinceSpawn = 0;
        if (waiting < 60) requests.push({ t: 0, to: null, lane: (Math.random() - 0.5) * 26 });
      }
      for (const r of requests) {
        r.t += dt * SPEED;
        if (r.t < 1) continue;
        if (!r.to) {
          const open = backends.filter((b) => b.inRotation);
          if (!open.length) { failed++; r.done = true; continue; }
          r.to = open.reduce((a, b) => (b.inFlight < a.inFlight ? b : a));
          r.to.inFlight++;
          r.t = 0;
        } else {
          r.done = true;
          if (r.to.alive) r.to.queue.push(0.5 + Math.random() * 0.5);
          else { failed++; r.to.inFlight--; }
        }
      }
      requests = requests.filter((r) => !r.done);
      for (const b of backends) {
        while (b.queue.length && b.busy.length < b.workers) b.busy.push(b.queue.shift());
        const left = b.busy.map((t) => t - dt).filter((t) => t > 0);
        served += b.busy.length - left.length;
        b.inFlight -= b.busy.length - left.length;
        b.busy = left;
      }
    }

    // A smooth S-curve between two points.
    const along = (from, to, t, lane) => {
      const ease = t * t * (3 - 2 * t);
      return [lerp(from.x, to.x, t), lerp(from.y, to.y, ease) + lane * Math.sin(Math.PI * t)];
    };

    function draw() {
      ctx.clearRect(0, 0, size.width, size.height);
      ctx.lineWidth = 2;
      const wire = (from, to, live) => {
        ctx.strokeStyle = trace;
        ctx.setLineDash(live ? [] : [4, 8]);
        ctx.beginPath();
        for (let i = 0; i <= 24; i++) ctx.lineTo(...along(from, to, i / 24, 0));
        ctx.stroke();
      };
      wire(client, center, true);
      backends.forEach((b) => wire(center, b, b.inRotation));
      ctx.setLineDash([]);
      for (const r of requests) {
        const [x, y] = r.to ? along(center, r.to, r.t, r.lane * 0.4) : along(client, center, r.t, r.lane);
        const lost = r.to && !r.to.alive;
        ctx.beginPath();
        ctx.arc(x, y, 4.5, 0, 7);
        if (lost) { ctx.strokeStyle = pale; ctx.stroke(); }
        else { ctx.fillStyle = gold; ctx.fill(); }
      }
    }

    function layout() {
      const box = net.getBoundingClientRect();
      const mid = (el, edge) => {
        const r = el.getBoundingClientRect();
        return { x: (edge ? r.left : r.left + r.width / 2) - box.left, y: r.top + r.height / 2 - box.top };
      };
      size = box;
      ctx = fit(canvas, box.width, box.height);
      center = mid(hub);
      client = { x: 0, y: center.y };
      backends.forEach((b) => Object.assign(b, mid(b.button, true)));
      draw();
    }

    function loop(now) {
      if (paused || !visible) { looping = false; return; }
      update(Math.min((now - last) / 1000, 0.05));
      last = now;
      draw();
      label();
      requestAnimationFrame(loop);
    }

    function wake() {
      $("pause").textContent = paused ? "Play" : "Pause";
      if (paused || !visible || looping) return;
      looping = true;
      last = performance.now();
      requestAnimationFrame(loop);
    }

    $("pause").addEventListener("click", () => { paused = !paused; wake(); });
    new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; wake(); }).observe(net);
    new ResizeObserver(layout).observe(net);
    layout();
    label();
    wake();
  })();
})();
