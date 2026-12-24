// Browser ports of four of my projects. Plain functions, no dependencies.
(function (root) {
  "use strict";

  // Ascon permutation, ported from Ascon-AEAD-Diffie-Hellman/src/Ascon.java
  const MASK = (1n << 64n) - 1n;
  const ROUND_CONSTANTS = [
    0x3cn, 0x2dn, 0x1en, 0x0fn, 0xf0n, 0xe1n, 0xd2n, 0xc3n,
    0xb4n, 0xa5n, 0x96n, 0x87n, 0x78n, 0x69n, 0x5an, 0x4bn,
  ];
  const ASCON_IV = 0x00001000808c0001n;
  const rotr = (x, n) => ((x >> n) | (x << (64n - n))) & MASK;
  const not = (x) => x ^ MASK;

  function asconRound(state, constant) {
    let [a, b, c, d, e] = state;
    c ^= constant;
    a ^= e; e ^= d; c ^= b;
    const t0 = not(a) & b, t1 = not(b) & c, t2 = not(c) & d, t3 = not(d) & e, t4 = not(e) & a;
    a ^= t1; b ^= t2; c ^= t3; d ^= t4; e ^= t0;
    b ^= a; a ^= e; d ^= c; c = not(c);
    return [
      a ^ rotr(a, 19n) ^ rotr(a, 28n),
      b ^ rotr(b, 61n) ^ rotr(b, 39n),
      c ^ rotr(c, 1n) ^ rotr(c, 6n),
      d ^ rotr(d, 10n) ^ rotr(d, 17n),
      e ^ rotr(e, 7n) ^ rotr(e, 41n),
    ];
  }

  // Every intermediate state, so the page can show the rounds one by one.
  function asconTrace(state, rounds) {
    const trace = [state];
    for (let i = 0; i < rounds; i++) {
      trace.push(asconRound(trace[i], ROUND_CONSTANTS[16 - rounds + i]));
    }
    return trace;
  }

  // Persistent AVL insert, ported from Persistent-AVL-VCS/src/PersistentAVLTree.java
  const heightOf = (n) => (n ? n.height : 0);
  const node = (name, left, right) =>
    Object.freeze({ name, left, right, height: 1 + Math.max(heightOf(left), heightOf(right)) });
  const balanceOf = (n) => heightOf(n.left) - heightOf(n.right);
  const rotateRight = (n) => node(n.left.name, n.left.left, node(n.name, n.left.right, n.right));
  const rotateLeft = (n) => node(n.right.name, node(n.name, n.left, n.right.left), n.right.right);

  function rebalance(n, rotations) {
    const balance = balanceOf(n);
    if (balance > 1) {
      const double = balanceOf(n.left) < 0;
      rotations.push((double ? "LR" : "LL") + " rotation at " + n.name);
      return rotateRight(node(n.name, double ? rotateLeft(n.left) : n.left, n.right));
    }
    if (balance < -1) {
      const double = balanceOf(n.right) > 0;
      rotations.push((double ? "RL" : "RR") + " rotation at " + n.name);
      return rotateLeft(node(n.name, n.left, double ? rotateRight(n.right) : n.right));
    }
    return n;
  }

  function avlInsert(n, name, rotations) {
    if (!n) return node(name, null, null);
    return name < n.name
      ? rebalance(node(n.name, avlInsert(n.left, name, rotations), n.right), rotations)
      : rebalance(node(n.name, n.left, avlInsert(n.right, name, rotations)), rotations);
  }

  // Two eviction policies with one interface: access(key, now) returns true on a hit
  // and otherwise tries to install the key. Slots stay fixed so they can be drawn.
  class LruCache {
    constructor(capacity) {
      this.capacity = capacity;
      this.entries = new Map(); // oldest access first
      this.slots = [];
    }
    access(key, now) {
      let entry = this.entries.get(key);
      const hit = Boolean(entry);
      if (hit) this.entries.delete(key);
      else if (this.slots.length < this.capacity) entry = { slot: this.slots.length };
      else {
        const [oldest, old] = this.entries.entries().next().value;
        this.entries.delete(oldest);
        entry = { slot: old.slot };
      }
      this.entries.set(key, entry);
      this.slots[entry.slot] = key;
      return hit;
    }
  }

  // Ported from IdleAwareValueCache in OnCache-Value-Aware-Eviction/src/policies.py,
  // with the tuned settings: beta 2, alpha 0.25, best of 32 samples, admission control.
  class ValueCache {
    constructor(capacity, { beta = 2, alpha = 0.25, sample = 32, random = Math.random } = {}) {
      Object.assign(this, { capacity, beta, alpha, sample, random });
      this.priorGap = 0.01;
      this.entries = new Map();
      this.slots = [];
      this.ghost = new Map(); // recently evicted or refused keys
    }
    score(entry, now) {
      const gap = entry.gap ?? this.priorGap;
      return Math.exp(-(now - entry.last) / (this.beta * gap)) / gap;
    }
    pickVictim(now) {
      const n = this.slots.length;
      const tries = Math.min(this.sample, n);
      let best = null, bestScore = 0;
      for (let i = 0; i < tries; i++) {
        const key = this.slots[this.sample >= n ? i : Math.floor(this.random() * n)];
        const entry = this.entries.get(key);
        const score = this.score(entry, now);
        if (best === null || score < bestScore || (score === bestScore && entry.last < this.entries.get(best).last)) {
          best = key;
          bestScore = score;
        }
      }
      return [best, bestScore];
    }
    remember(key, last, gap) {
      this.ghost.delete(key);
      this.ghost.set(key, { last, gap });
      if (this.ghost.size > this.capacity) this.ghost.delete(this.ghost.keys().next().value);
    }
    recall(key, now) {
      const past = this.ghost.get(key);
      if (!past) return null;
      this.ghost.delete(key);
      const seen = Math.max(now - past.last, 1e-9);
      return past.gap === null ? seen : past.gap + this.alpha * (seen - past.gap);
    }
    access(key, now) {
      const entry = this.entries.get(key);
      if (entry) {
        const gap = now - entry.last;
        if (gap <= 0) return true;
        if (entry.gap === null) {
          entry.gap = gap;
          this.priorGap += this.alpha * (gap - this.priorGap);
        } else entry.gap += this.alpha * (gap - entry.gap);
        entry.last = now;
        return true;
      }
      const gap = this.recall(key, now);
      let slot = this.slots.length;
      if (slot >= this.capacity) {
        const [victim, victimScore] = this.pickVictim(now);
        if (1 / (gap ?? this.priorGap) < victimScore) {
          this.remember(key, now, gap);
          return false;
        }
        const old = this.entries.get(victim);
        this.remember(victim, old.last, old.gap);
        this.entries.delete(victim);
        slot = old.slot;
      }
      this.entries.set(key, { last: now, gap, slot });
      this.slots[slot] = key;
      return false;
    }
  }

  // Dijkstra, ported from sdn-routing/controllers/routing.py
  function shortestPath(graph, source, target) {
    const frontier = [{ cost: 0, node: source, path: [source] }];
    const visited = new Set();
    while (frontier.length) {
      frontier.sort((a, b) => a.cost - b.cost || a.node.localeCompare(b.node));
      const { cost, node, path } = frontier.shift();
      if (node === target) return { cost, path };
      if (visited.has(node)) continue;
      visited.add(node);
      for (const [next, step] of Object.entries(graph[node] || {})) {
        if (!visited.has(next)) frontier.push({ cost: cost + step, node: next, path: [...path, next] });
      }
    }
    return null;
  }

  const api = { ASCON_IV, asconTrace, avlInsert, LruCache, ValueCache, shortestPath };
  if (typeof module !== "undefined") module.exports = api;
  else root.Algorithms = api;
})(typeof self !== "undefined" ? self : this);
