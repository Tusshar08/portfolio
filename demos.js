(function () {
  "use strict";

  const { $, color, reduced, lerp, clamp, fit } = window.Site;
  const { LruCache, ValueCache, shortestPath } = window.Algorithms;
  const TAU = Math.PI * 2;

  /* ---------- Container cache: two policies, one stream of packets ---------- */
  (function cache() {
    const SLOTS = 120, OPEN = 60, SPEED = 0.12; // simulated seconds per real second
    const wait = (mean) => -Math.log(1 - Math.random()) * mean;
    const sides = [
      { canvas: $("cache-lru"), rate: $("rate-lru"), cache: new LruCache(SLOTS), recent: [] },
      { canvas: $("cache-value"), rate: $("rate-value"), cache: new ValueCache(SLOTS), recent: [] },
    ];
    const slider = $("load"), pause = $("cache-pause");
    const gold = color("--gold"), mask = color("--mask"), soft = "#9db8ad";

    let now = 0, nextShort = 0, shortCount = 0, load = +slider.value;
    const open = Array.from({ length: OPEN }, (_, i) => ({ key: i, next: wait(0.1) }));
    let short = [];
    let visible = false, paused = reduced.matches, looping = false, last = 0, shownAt = 0;

    function advance(until) {
      const packets = [];
      for (const flow of open) {
        while (flow.next < until) {
          packets.push([flow.next, flow.key]);
          flow.next += wait(0.1);
        }
      }
      while (nextShort < until) {
        short.push({ key: `s${shortCount++}`, next: nextShort, left: 2 + Math.floor(wait(4)) });
        nextShort += wait(1 / load);
      }
      for (const flow of short) {
        while (flow.left > 0 && flow.next < until) {
          packets.push([flow.next, flow.key]);
          flow.next += wait(0.001);
          flow.left--;
        }
      }
      short = short.filter((flow) => flow.left > 0);
      packets.sort((a, b) => a[0] - b[0]);
      for (const side of sides) {
        for (const [time, key] of packets) {
          const hit = side.cache.access(key, time);
          if (typeof key === "number") side.recent.push(hit);
        }
        if (side.recent.length > 500) side.recent.splice(0, side.recent.length - 500);
      }
      now = until;
    }

    function draw() {
      for (const { ctx, width, canvas, cache } of sides) {
        const cols = 15, pitch = width / cols;
        ctx.clearRect(0, 0, width, canvas.clientHeight);
        for (let i = 0; i < SLOTS; i++) {
          const isOpen = typeof cache.slots[i] === "number";
          ctx.beginPath();
          ctx.arc(((i % cols) + 0.5) * pitch, (Math.floor(i / cols) + 0.5) * pitch, pitch * (isOpen ? 0.38 : 0.14), 0, TAU);
          ctx.fillStyle = isOpen ? gold : soft;
          ctx.fill();
          if (isOpen) {
            ctx.strokeStyle = mask;
            ctx.lineWidth = 2;
            ctx.stroke();
          }
        }
      }
    }

    function report() {
      for (const { recent, rate } of sides) {
        rate.textContent = `${Math.round((recent.filter(Boolean).length / recent.length) * 100)}%`;
      }
    }

    function layout() {
      for (const side of sides) {
        side.width = side.canvas.clientWidth;
        side.ctx = fit(side.canvas, side.width, side.canvas.clientHeight);
      }
      draw();
    }

    function loop(time) {
      if (paused || !visible) { looping = false; return; }
      advance(now + Math.min((time - last) / 1000, 0.05) * SPEED);
      last = time;
      draw();
      if (time - shownAt > 300) { shownAt = time; report(); }
      requestAnimationFrame(loop);
    }

    function wake() {
      pause.textContent = paused ? "Play" : "Pause";
      if (paused || !visible || looping) return;
      looping = true;
      last = performance.now();
      requestAnimationFrame(loop);
    }

    slider.addEventListener("input", () => {
      load = +slider.value;
      $("load-value").textContent = `${load.toLocaleString("en")} per second`;
      nextShort = Math.min(nextShort, now + wait(1 / load));
      // While paused there is no motion, so jump ahead to show the effect.
      if (paused) { advance(now + 1.5); draw(); report(); }
    });
    pause.addEventListener("click", () => { paused = !paused; wake(); });

    $("load-value").textContent = `${load} per second`;
    advance(2); // start with full, settled caches
    layout();
    report();
    new ResizeObserver(layout).observe(sides[0].canvas);
    new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; wake(); }).observe(sides[0].canvas.closest(".caches"));
  })();

  /* ---------- RoadGuard: outputs of the trained models, looked up ---------- */
  (function road() {
    const data = window.ROADGUARD;
    const CAUSES = {
      vehicle_breakdown: "Breakdown", accident: "Accident", water_logging: "Flooding", tree_fall: "Fallen tree",
      construction: "Construction", pot_holes: "Potholes", public_event: "Public event", congestion: "Congestion",
    };
    const BANDS = ["up to 1 hour", "1 to 4 hours", "4 to 24 hours", "more than a day"];
    const RISKS = ["low", "medium", "high", "critical"];
    const canvas = $("road-map"), select = $("road-corridor"), slider = $("road-hour");
    const points = Uint8Array.from(atob(data.points), (c) => c.charCodeAt(0)); // x, y, road
    const gold = color("--gold"), dim = "#3d8a70";
    let cause = 3, road = 0, ctx, box;

    const buttons = data.causes.map((key, i) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = CAUSES[key];
      button.addEventListener("click", () => { cause = i; update(); });
      $("road-causes").append(button);
      return button;
    });
    data.corridors.forEach((name, i) => select.add(new Option(name, i)));

    const clock = (h) => (h === 0 ? "midnight" : h === 12 ? "noon" : h < 12 ? `${h} am` : `${h - 12} pm`);

    function update() {
      buttons.forEach((b, i) => b.setAttribute("aria-pressed", i === cause));
      select.value = road;
      const hour = +slider.value;
      $("road-hour-value").textContent = clock(data.hours[hour]);
      slider.setAttribute("aria-valuetext", clock(data.hours[hour]));
      const [closure, band, risk] = data.preds[road][cause * data.hours.length + hour];
      $("road-closure").textContent = `${closure}%`;
      $("road-band").textContent = BANDS[band];
      $("road-risk").textContent = RISKS[risk];
      draw();
    }

    // Fit the city into the canvas without stretching it.
    function place(i) {
      return [box.x + (points[i] / 255) * box.w, box.y + (points[i + 1] / 255) * box.h];
    }

    function draw() {
      ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
      for (const chosen of [false, true]) {
        ctx.fillStyle = chosen ? gold : dim;
        ctx.beginPath();
        const r = chosen ? 3.2 : 1.7;
        for (let i = 0; i < points.length; i += 3) {
          if ((points[i + 2] === road) !== chosen) continue;
          const [x, y] = place(i);
          ctx.moveTo(x + r, y);
          ctx.arc(x, y, r, 0, TAU);
        }
        ctx.fill();
      }
    }

    function layout() {
      const width = canvas.clientWidth, height = canvas.clientHeight, pad = 8;
      ctx = fit(canvas, width, height);
      const h = Math.min(height - pad * 2, (width - pad * 2) / data.aspect);
      const w = h * data.aspect;
      box = { x: (width - w) / 2, y: (height - h) / 2, w, h };
      draw();
    }

    canvas.addEventListener("click", (event) => {
      const at = canvas.getBoundingClientRect();
      const px = event.clientX - at.left, py = event.clientY - at.top;
      let nearest = 40 * 40;
      for (let i = 0; i < points.length; i += 3) {
        if (points[i + 2] === 255) continue;
        const [x, y] = place(i);
        const gap = (x - px) ** 2 + (y - py) ** 2;
        if (gap < nearest) { nearest = gap; road = points[i + 2]; }
      }
      update();
    });
    select.addEventListener("change", () => { road = +select.value; update(); });
    slider.addEventListener("input", update);

    layout();
    update();
    new ResizeObserver(layout).observe(canvas);
  })();

  /* ---------- Brain tumor: paint a mask, get scored on overlap ---------- */
  (function tumor() {
    const N = 240, BRUSH = 7; // BraTS slices are 240 by 240 pixels
    const canvas = $("scan"), ctx = canvas.getContext("2d");
    const scan = new OffscreenCanvas(N, N), paint = new OffscreenCanvas(N, N);
    const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const gold = rgb(color("--gold"));
    let truth, mask, outline, answered = false, cursor = null, last = null;

    // Smooth random texture: a coarse grid of values, blended between.
    function noise(cells) {
      const grid = Float32Array.from({ length: (cells + 2) ** 2 }, Math.random);
      return (x, y) => {
        const gx = (x / N) * cells, gy = (y / N) * cells;
        const ix = Math.floor(gx), iy = Math.floor(gy);
        const sx = gx - ix, sy = gy - iy, w = cells + 2;
        const tx = sx * sx * (3 - 2 * sx), ty = sy * sy * (3 - 2 * sy);
        const at = (a, b) => grid[(iy + b) * w + ix + a];
        return lerp(lerp(at(0, 0), at(1, 0), tx), lerp(at(0, 1), at(1, 1), tx), ty);
      };
    }

    function newScan() {
      const broad = noise(6), folds = noise(20), grain = noise(90);
      const side = Math.random() < 0.5 ? -1 : 1;
      const cx = N / 2 + side * (34 + Math.random() * 14), cy = N / 2 + (Math.random() - 0.5) * 80;
      const size = 17 + Math.random() * 9;
      const waves = [2, 3, 5].map((k) => [k, (0.28 / k) * (0.6 + Math.random()), Math.random() * TAU]);
      truth = new Uint8Array(N * N);
      mask = new Uint8Array(N * N);
      const image = new ImageData(N, N);
      for (let y = 0; y < N; y++) {
        for (let x = 0; x < N; x++) {
          const i = y * N + x;
          const u = (x - N / 2) / 88, v = (y - N / 2) / 106;
          const r = Math.hypot(u, v) + (broad(x, y) - 0.5) * 0.04;
          let light = 0;
          if (r < 0.9) {
            const ridge = Math.abs(folds(x, y) - 0.5) * 2; // dark creases between folds
            light = 82 + broad(x, y) * 34 + (r > 0.55 ? (ridge - 0.45) * 52 : 0);
            if (Math.abs(u) < 0.014) light *= 0.45; // the midline
            const horn = Math.hypot((Math.abs(u) - 0.13 - v * v * 0.5) / 0.075, (v + 0.03) / 0.27);
            light *= clamp((horn - 0.75) * 3, 0.22, 1); // ventricles
            const dx = x - cx, dy = y - cy, angle = Math.atan2(dy, dx);
            const edge = size * waves.reduce((sum, [k, a, p]) => sum + a * Math.sin(k * angle + p), 1);
            const depth = edge - Math.hypot(dx, dy);
            if (depth > 0) truth[i] = 1;
            light = lerp(light, 178 + folds(x, y) * 60, clamp(depth / 5 + 0.5, 0, 1));
          } else if (r > 0.97 && r < 1.05) light = 120 + broad(x, y) * 50; // skull
          light += (grain(x, y) - 0.5) * 26 * (light > 0 ? 1 : 0.25);
          image.data.set([light * 0.96, light, light * 0.98, 255], i * 4);
        }
      }
      scan.getContext("2d").putImageData(image, 0, 0);
      outline = [];
      for (let i = N; i < N * N - N; i++) {
        if (truth[i] && !(truth[i - 1] && truth[i + 1] && truth[i - N] && truth[i + N])) outline.push(i);
      }
      clear();
    }

    function clear() {
      mask.fill(0);
      answered = false;
      $("scan-message").textContent = "Both scores measure overlap with the true outline. 1.00 is a perfect match.";
      score();
      draw();
    }

    function dab(x, y) {
      for (let j = -BRUSH; j <= BRUSH; j++) {
        for (let i = -BRUSH; i <= BRUSH; i++) {
          const px = Math.round(x) + i, py = Math.round(y) + j;
          if (i * i + j * j <= BRUSH * BRUSH && px >= 0 && py >= 0 && px < N && py < N) mask[py * N + px] = 1;
        }
      }
    }

    function score() {
      let both = 0, painted = 0, real = 0;
      for (let i = 0; i < N * N; i++) {
        both += mask[i] & truth[i];
        painted += mask[i];
        real += truth[i];
      }
      const dice = (2 * both) / (painted + real), iou = both / (painted + real - both);
      $("dice").textContent = dice.toFixed(2);
      $("iou").textContent = iou.toFixed(2);
      return { dice, painted };
    }

    function draw() {
      const image = new ImageData(N, N);
      for (let i = 0; i < N * N; i++) if (mask[i]) image.data.set([...gold, 130], i * 4);
      if (answered) for (const i of outline) image.data.set([255, 255, 255, 255], i * 4);
      paint.getContext("2d").putImageData(image, 0, 0);
      const size = canvas.width;
      ctx.drawImage(scan, 0, 0, size, size);
      ctx.drawImage(paint, 0, 0, size, size);
      if (cursor) {
        const k = size / N;
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cursor.x * k, cursor.y * k, BRUSH * k, 0, TAU);
        ctx.stroke();
      }
    }

    function point(event) {
      const box = canvas.getBoundingClientRect();
      return { x: ((event.clientX - box.left) / box.width) * N, y: ((event.clientY - box.top) / box.height) * N };
    }

    canvas.addEventListener("pointerdown", (event) => {
      if (event.button) return;
      canvas.setPointerCapture(event.pointerId);
      last = cursor = point(event);
      dab(last.x, last.y);
      score();
      draw();
    });
    canvas.addEventListener("pointermove", (event) => {
      cursor = point(event);
      if (last) {
        const steps = Math.ceil(Math.hypot(cursor.x - last.x, cursor.y - last.y) / 3) || 1;
        for (let i = 1; i <= steps; i++) dab(lerp(last.x, cursor.x, i / steps), lerp(last.y, cursor.y, i / steps));
        last = cursor;
        score();
      }
      draw();
    });
    const lift = () => { last = null; };
    canvas.addEventListener("pointerup", lift);
    canvas.addEventListener("pointercancel", lift);
    canvas.addEventListener("pointerleave", () => { if (!last) { cursor = null; draw(); } });
    canvas.addEventListener("keydown", (event) => {
      const move = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, -5], ArrowDown: [0, 5] }[event.key];
      if (!move && event.key !== " ") return;
      event.preventDefault();
      cursor = cursor || { x: N / 2, y: N / 2 };
      if (move) cursor = { x: clamp(cursor.x + move[0], 0, N), y: clamp(cursor.y + move[1], 0, N) };
      else { dab(cursor.x, cursor.y); score(); }
      draw();
    });

    $("scan-answer").addEventListener("click", () => {
      answered = true;
      const { dice, painted } = score();
      $("scan-message").textContent = !painted
        ? "The white line is the true outline. Paint inside it to see the scores climb."
        : dice > 0.85 ? `The white line is the true outline. ${dice.toFixed(2)} is a close match.`
        : `The white line is the true outline. You matched ${dice.toFixed(2)} of a possible 1.00.`;
      draw();
    });
    $("scan-clear").addEventListener("click", clear);
    $("scan-new").addEventListener("click", newScan);
    newScan();
  })();

  /* ---------- Date invite: the note from the real app, with nothing sent ---------- */
  (function date() {
    const LINES = ["No", "Are you sure?", "Pretty please?", "Think again", "Last chance", "Maybe later"];
    const note = $("note"), no = $("note-no"), yes = $("note-yes"), row = $("note-answers");
    const front = $("note-front"), heart = $("note-heart");
    let dodges = 0;

    function state(name) {
      note.dataset.state = name;
      // Faces you can't see can't be focused either.
      front.inert = name !== "front";
      heart.parentElement.inert = name !== "back";
      note.querySelector(".inside").inert = name === "front" || name === "back";
    }

    function dodge() {
      if (dodges >= LINES.length - 1) return false;
      dodges++;
      no.lastChild.textContent = LINES[dodges];
      // Run along the space below Yes, switching sides each time. The last line stops
      // running and settles in the middle: a real way out.
      const room = row.clientWidth - no.offsetWidth;
      const side = dodges === LINES.length - 1 ? 0.5 : (dodges % 2 ? 0.7 : 0) + Math.random() * 0.3;
      no.style.translate = `${side * room - no.offsetLeft}px ${(0.75 + Math.random() * 0.25) * (row.clientHeight - no.offsetHeight)}px`;
      yes.style.scale = dodges === LINES.length - 1 ? "" : 1 + dodges * 0.05;
      return true;
    }

    function answer(text) {
      state("done");
      $("note-reply").textContent = text;
      $("note-again").focus({ preventScroll: true });
    }

    function reset() {
      dodges = 0;
      no.lastChild.textContent = LINES[0];
      no.style.translate = yes.style.scale = "";
      $("note-reply").textContent = "";
      state("front");
    }

    front.addEventListener("click", () => { state("back"); heart.focus({ preventScroll: true }); });
    heart.addEventListener("click", () => { state("open"); $("note-ask").focus({ preventScroll: true }); });
    yes.addEventListener("click", () => answer("It’s a date."));
    no.addEventListener("pointerenter", (event) => { if (event.pointerType === "mouse") dodge(); });
    no.addEventListener("click", () => { if (!dodge()) answer("No worries. Maybe another time."); });
    $("note-again").addEventListener("click", () => { reset(); front.focus({ preventScroll: true }); });
    reset();
  })();

  /* ---------- Attack and defense: measured results, shown as 100 pictures ---------- */
  (function attack() {
    // Each case turns the chosen settings into counts out of 100, rounded from the reported run.
    const CASES = [
      {
        name: "Disguise a picture",
        groups: [["Attack", ["None", "One step (FGSM)", "20 steps (PGD)"]], ["Model", ["Standard", "Trained against attacks"]]],
        show([strength, model]) {
          const right = [[88, 66], [4, 43], [0, 40]][strength][model];
          return { counts: [right, 100 - right], keys: ["Read correctly", "Read wrongly"], what: "of 100 pictures are read correctly" };
        },
        note: "Measured on all 10,000 test pictures, with each pixel allowed to move by 8 out of 255. The hardened model holds up far better, and pays for it on untouched pictures.",
      },
      {
        name: "Poison the labels",
        groups: [["Training data", ["Honest", "30% of cats labeled dog", "Suspects removed"]]],
        show([data]) {
          const [cat, dog] = [[74, 11], [56, 28], [58, 26]][data];
          return { counts: [cat, 100 - cat - dog, dog], keys: ["Called a cat", "Called something else", "Called a dog"], big: dog, what: "of 100 cats are called dogs" };
        },
        note: "The filter removed 4,414 training pictures it suspected, but only 16% of them had really been relabeled, so it barely helped.",
      },
      {
        name: "Spot the training data",
        groups: [["Defense", ["Off", "On"]]],
        show([defense]) {
          const right = [65, 52][defense];
          return { counts: [right, 100 - right], keys: ["Guessed right", "Guessed wrong"], what: "of 100 guesses are right. A coin would get 50" };
        },
        note: "The attacker guesses whether a picture was used in training. The defense (dropout, augmentation, label smoothing, weight decay) cost almost no accuracy: 77.1% before, 76.7% after.",
      },
    ];
    const chosen = CASES.map((c) => c.groups.map(() => 0));
    let current = 0;

    const dots = Array.from({ length: 100 }, () => $("attack-grid").appendChild(document.createElement("i")));

    const chips = (parent, labels, pick) => labels.map((text, i) => {
      const button = parent.appendChild(document.createElement("button"));
      button.type = "button";
      button.textContent = text;
      button.addEventListener("click", () => { pick(i); update(); });
      return button;
    });

    const kinds = chips($("attack-kinds"), CASES.map((c) => c.name), (i) => { current = i; });
    const panels = CASES.map((c, n) => {
      const panel = $("attack-groups").appendChild(document.createElement("div"));
      const rows = c.groups.map(([title, labels], g) => {
        const set = panel.appendChild(document.createElement("fieldset"));
        set.appendChild(document.createElement("legend")).textContent = title;
        const row = set.appendChild(document.createElement("div"));
        row.className = "chips";
        return chips(row, labels, (i) => { chosen[n][g] = i; });
      });
      return { panel, rows };
    });

    function update() {
      const { show, note } = CASES[current];
      const { counts, keys, big = counts[0], what } = show(chosen[current]);
      kinds.forEach((b, i) => b.setAttribute("aria-pressed", i === current));
      panels.forEach(({ panel, rows }, n) => {
        panel.hidden = n !== current;
        rows.forEach((row, g) => row.forEach((b, i) => b.setAttribute("aria-pressed", i === chosen[n][g])));
      });
      const kind = counts.length === 2 ? ["good", "bad"] : ["good", "other", "bad"];
      const order = counts.flatMap((count, i) => Array(count).fill(kind[i]));
      dots.forEach((dot, i) => { dot.className = order[i]; });
      $("attack-count").textContent = big;
      $("attack-what").textContent = what;
      $("attack-key").replaceChildren(...keys.map((text, i) => {
        const item = document.createElement("span");
        item.appendChild(document.createElement("i")).className = `dot ${kind[i]}`;
        item.append(text);
        return item;
      }));
      $("attack-note").textContent = note;
    }

    update();
  })();

  /* ---------- SDN routing: the controller's path calculation on the ring ---------- */
  (function sdn() {
    const NS = "http://www.w3.org/2000/svg";
    const svg = $("ring");
    const SWITCHES = { s1: [100, 75], s2: [260, 75], s3: [260, 235], s4: [100, 235] };
    const HOSTS = { h1: ["s1", 34, 24], h2: ["s2", 326, 24], h3: ["s3", 326, 286], h4: ["s4", 34, 286] };
    const LINKS = [
      { ends: ["s1", "s2"], mbps: 2, label: [180, 52, "middle"] },
      { ends: ["s2", "s3"], mbps: 2, label: [272, 148, "start"] },
      { ends: ["s3", "s4"], mbps: 1, label: [180, 254, "middle"] },
      { ends: ["s4", "s1"], mbps: 1, label: [88, 148, "end"] },
    ];
    const STATES = ["free", "busy", "down"];
    let aware = true;

    const add = (parent, tag, attributes = {}, text = "") => {
      const el = parent.appendChild(document.createElementNS(NS, tag));
      for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, value);
      el.textContent = text;
      return el;
    };
    const line = (parent, [x1, y1], [x2, y2], kind) => add(parent, "line", { x1, y1, x2, y2, class: kind });

    for (const [name, [at, x, y]] of Object.entries(HOSTS)) line(svg, [x, y], SWITCHES[at], "drop");

    for (const link of LINKS) {
      link.state = 0;
      link.group = add(svg, "g", { role: "button", tabindex: "0" });
      const [from, to] = link.ends.map((end) => SWITCHES[end]);
      line(link.group, from, to, "hit");
      line(link.group, from, to, "wire");
      const [x, y, anchor] = link.label;
      link.speed = add(link.group, "text", { x, y, "text-anchor": anchor }, "");
      link.note = add(link.group, "text", { x, y: y + 16, "text-anchor": anchor, class: "cost" }, "");
      const cycle = () => { link.state = (link.state + 1) % STATES.length; update(); };
      link.group.addEventListener("click", cycle);
      link.group.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        cycle();
      });
    }

    const flow = add(svg, "path", { class: "flow" });
    for (const [name, [x, y]] of Object.entries(SWITCHES)) {
      add(svg, "rect", { x: x - 18, y: y - 14, width: 36, height: 28, rx: 6, class: "switch" });
      add(svg, "text", { x, y: y + 5, "text-anchor": "middle", class: "name" }, name);
    }
    for (const [name, [, x, y]] of Object.entries(HOSTS)) {
      add(svg, "circle", { cx: x, cy: y, r: 15, class: name === "h1" || name === "h3" ? "host ends" : "host" });
      add(svg, "text", { x, y: y + 5, "text-anchor": "middle", class: "name" }, name);
    }

    const cost = (link) => 10 / link.mbps + (aware && link.state === 1 ? 50 : 0);

    function update() {
      const graph = {};
      for (const link of LINKS) {
        const [u, v] = link.ends, state = STATES[link.state];
        link.group.setAttribute("class", `link ${state}`);
        link.speed.textContent = state === "free" ? `${link.mbps} Mbps` : state;
        link.note.textContent = state === "down" ? "" : `cost ${cost(link)}`;
        link.group.setAttribute("aria-label", `Link ${u} to ${v}, ${link.mbps} Mbps, ${state}. Click to change.`);
        if (state === "down") continue;
        (graph[u] ||= {})[v] = cost(link);
        (graph[v] ||= {})[u] = cost(link);
      }

      const route = shortestPath(graph, "s1", "s3");
      const points = route && [HOSTS.h1.slice(1), ...route.path.map((s) => SWITCHES[s]), HOSTS.h3.slice(1)];
      flow.setAttribute("d", points ? `M${points.join("L")}` : "");
      $("sdn-route").textContent = route ? ["h1", ...route.path, "h3"].join(" → ") : "no path at all";

      const other = route && (route.path[1] === "s2" ? "s4" : "s2");
      const around = other && graph.s1?.[other] !== undefined && graph[other]?.s3 !== undefined;
      $("sdn-other").textContent = !route ? "Both ways to h3 are cut."
        : around ? `Cost ${route.cost}. The other way round would cost ${graph.s1[other] + graph[other].s3}.`
        : `Cost ${route.cost}. The other way round is cut.`;

      const measuredCase = LINKS.map((l) => l.state).join("") === "0100";
      $("sdn-measured").textContent = !measuredCase ? ""
        : aware ? "In my Mininet run of this case the new transfer got 1.03 Mbps and the busy stream lost nothing."
        : "In my Mininet run of this case the new transfer got 0.74 Mbps and the busy stream lost 6% of its packets.";

      modes.forEach(([button, value]) => button.setAttribute("aria-pressed", value === aware));
    }

    const modes = [["Watches traffic", true], ["Bandwidth only", false]].map(([text, value]) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = text;
      button.addEventListener("click", () => { aware = value; update(); });
      $("sdn-modes").append(button);
      return [button, value];
    });
    $("sdn-reset").addEventListener("click", () => { LINKS.forEach((l) => { l.state = 0; }); update(); });

    LINKS[1].state = 1; // start with the case that was measured
    update();
  })();

  /* ---------- Travel posts: a strip you swipe, or step through with the arrows ---------- */
  (function travel() {
    const strip = $("posts"), back = $("posts-back"), next = $("posts-next");
    const step = (way) => {
      const post = strip.firstElementChild;
      const width = post.offsetWidth + parseFloat(getComputedStyle(strip).columnGap);
      strip.scrollBy({ left: way * width, behavior: reduced.matches ? "auto" : "smooth" });
    };
    const ends = () => {
      back.disabled = strip.scrollLeft < 8;
      next.disabled = strip.scrollLeft > strip.scrollWidth - strip.clientWidth - 8;
    };
    back.addEventListener("click", () => step(-1));
    next.addEventListener("click", () => step(1));
    strip.addEventListener("scroll", ends, { passive: true });
    new ResizeObserver(ends).observe(strip);
    ends();

    // Clips play while on screen, unless the visitor paused them or prefers less motion.
    for (const video of strip.querySelectorAll("video")) {
      const button = video.nextElementSibling;
      const name = video.getAttribute("aria-label");
      let wanted = !reduced.matches, seen = false;
      const sync = () => {
        if (wanted && seen) video.play().catch(() => {});
        else video.pause();
        button.textContent = wanted ? "Pause" : "Play";
        button.setAttribute("aria-label", `${button.textContent} video: ${name}`);
      };
      button.addEventListener("click", () => { wanted = !wanted; sync(); });
      new IntersectionObserver(([entry]) => { seen = entry.isIntersecting; sync(); }, { threshold: 0.5 }).observe(video);
      sync();
    }
  })();
})();
