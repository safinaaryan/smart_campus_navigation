(() => {
  "use strict";

  /* ------------------------------------------------------------------
   * Campus data
   * Coordinates are positions on the SVG map (viewBox 0 0 820 500).
   * Road distances are in metres. Roads are bidirectional.
   * ---------------------------------------------------------------- */
  const PLACES = Object.freeze({
    "Main Gate":     { x: 95,  y: 250 },
    "Admin Office":  { x: 240, y: 100 },
    "Library":       { x: 420, y: 70 },
    "Computer Lab":  { x: 650, y: 120 },
    "Cafeteria":     { x: 260, y: 310 },
    "Classroom A":   { x: 440, y: 250 },
    "Classroom B":   { x: 660, y: 340 },
    "Auditorium":    { x: 440, y: 440 },
    "Hostel":        { x: 740, y: 440 },
    "Sports Ground": { x: 95,  y: 440 }
  });

  const ROADS = Object.freeze([
    ["Main Gate", "Admin Office", 150],
    ["Main Gate", "Cafeteria", 120],
    ["Main Gate", "Sports Ground", 200],
    ["Admin Office", "Library", 170],
    ["Admin Office", "Cafeteria", 100],
    ["Library", "Computer Lab", 200],
    ["Library", "Classroom A", 160],
    ["Cafeteria", "Classroom A", 180],
    ["Cafeteria", "Auditorium", 220],
    ["Classroom A", "Computer Lab", 140],
    ["Classroom A", "Classroom B", 190],
    ["Classroom A", "Auditorium", 170],
    ["Computer Lab", "Classroom B", 180],
    ["Classroom B", "Hostel", 130],
    ["Auditorium", "Hostel", 300],
    ["Sports Ground", "Auditorium", 350]
  ]);

  const graph = new Map(Object.keys(PLACES).map((name) => [name, []]));
  for (const [a, b, d] of ROADS) {
    if (!graph.has(a) || !graph.has(b)) {
      throw new Error(`Road references an unknown place: ${a} - ${b}`);
    }
    graph.get(a).push({ to: b, d });
    graph.get(b).push({ to: a, d });
  }

  /* ------------------------------------------------------------------
   * Search
   * Both strategies return { path, distance } or null if unreachable.
   * ---------------------------------------------------------------- */
  class MinHeap {
    constructor() { this.items = []; }

    get size() { return this.items.length; }

    push(item) {
      const a = this.items;
      a.push(item);
      let i = a.length - 1;
      while (i > 0) {
        const parent = (i - 1) >> 1;
        if (a[parent].cost <= a[i].cost) break;
        [a[parent], a[i]] = [a[i], a[parent]];
        i = parent;
      }
    }

    pop() {
      const a = this.items;
      const top = a[0];
      const last = a.pop();
      if (a.length > 0) {
        a[0] = last;
        let i = 0;
        for (;;) {
          const l = 2 * i + 1;
          const r = l + 1;
          let m = i;
          if (l < a.length && a[l].cost < a[m].cost) m = l;
          if (r < a.length && a[r].cost < a[m].cost) m = r;
          if (m === i) break;
          [a[m], a[i]] = [a[i], a[m]];
          i = m;
        }
      }
      return top;
    }
  }

  function buildPath(parent, goal) {
    const path = [];
    for (let node = goal; node !== undefined; node = parent.get(node)) path.push(node);
    return path.reverse();
  }

  // Uniform-cost search: minimises total distance. O((V + E) log V).
  function shortestDistance(start, goal) {
    const dist = new Map([[start, 0]]);
    const parent = new Map();
    const heap = new MinHeap();
    heap.push({ node: start, cost: 0 });

    while (heap.size > 0) {
      const { node, cost } = heap.pop();
      if (cost > dist.get(node)) continue; // stale queue entry
      if (node === goal) return { path: buildPath(parent, goal), distance: cost };

      for (const { to, d } of graph.get(node)) {
        const next = cost + d;
        if (next < (dist.get(to) ?? Infinity)) {
          dist.set(to, next);
          parent.set(to, node);
          heap.push({ node: to, cost: next });
        }
      }
    }
    return null;
  }

  // Breadth-first search: minimises road segments. Among routes with the
  // same number of segments, the shortest distance wins. O(V + E).
  function fewestSegments(start, goal) {
    const hops = new Map([[start, 0]]);
    const dist = new Map([[start, 0]]);
    const parent = new Map();
    const queue = [start];

    for (let i = 0; i < queue.length; i++) {
      const node = queue[i];
      if (node === goal) return { path: buildPath(parent, goal), distance: dist.get(goal) };

      const nextHops = hops.get(node) + 1;
      for (const { to, d } of graph.get(node)) {
        const next = dist.get(node) + d;
        if (!hops.has(to)) {
          hops.set(to, nextHops);
          dist.set(to, next);
          parent.set(to, node);
          queue.push(to);
        } else if (hops.get(to) === nextHops && next < dist.get(to)) {
          dist.set(to, next);
          parent.set(to, node);
        }
      }
    }
    return null;
  }

  const STRATEGIES = Object.freeze({
    distance: { label: "Shortest distance", method: "Uniform-cost search", run: shortestDistance },
    segments: { label: "Fewest segments", method: "Breadth-first search", run: fewestSegments }
  });

  const legDistance = (a, b) => graph.get(a).find((road) => road.to === b).d;
  const edgeKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

  /* ------------------------------------------------------------------
   * DOM helpers
   * ---------------------------------------------------------------- */
  const SVG_NS = "http://www.w3.org/2000/svg";

  function svgEl(tag, attrs = {}, text) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function h(tag, className, ...children) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    el.append(...children);
    return el;
  }

  const form = document.getElementById("planner");
  const startSel = document.getElementById("start");
  const endSel = document.getElementById("end");
  const clearBtn = document.getElementById("clear");
  const resultBox = document.getElementById("result");
  const svg = document.getElementById("map");

  /* ------------------------------------------------------------------
   * Map (built once, then updated through CSS classes)
   * ---------------------------------------------------------------- */
  const BOX = { w: 116, h: 38 };
  const roadEls = new Map();
  const nodeEls = new Map();

  function buildMap() {
    const roadLayer = svgEl("g");
    const badgeLayer = svgEl("g");
    const nodeLayer = svgEl("g");

    for (const [a, b, d] of ROADS) {
      const p = PLACES[a];
      const q = PLACES[b];
      const line = svgEl("line", { x1: p.x, y1: p.y, x2: q.x, y2: q.y, class: "road" });
      roadLayer.append(line);
      roadEls.set(edgeKey(a, b), line);

      const mx = (p.x + q.x) / 2;
      const my = (p.y + q.y) / 2;
      badgeLayer.append(
        svgEl("rect", { x: mx - 22, y: my - 9, width: 44, height: 18, rx: 4, class: "dist-bg" }),
        svgEl("text", { x: mx, y: my, class: "dist", "dominant-baseline": "central" }, `${d} m`)
      );
    }

    for (const [name, { x, y }] of Object.entries(PLACES)) {
      const g = svgEl("g", { class: "place", role: "button", tabindex: "0", "aria-label": name });
      g.append(
        svgEl("rect", { x: x - BOX.w / 2, y: y - BOX.h / 2, width: BOX.w, height: BOX.h, rx: 6 }),
        svgEl("text", { x, y, "dominant-baseline": "central" }, name)
      );
      g.addEventListener("click", () => selectPlace(name));
      g.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          selectPlace(name);
        }
      });
      nodeLayer.append(g);
      nodeEls.set(name, g);
    }

    svg.append(roadLayer, badgeLayer, nodeLayer);
  }

  function updateMap(path = null) {
    const onRoute = new Set(path);
    const legs = new Set();
    if (path) {
      for (let i = 0; i < path.length - 1; i++) legs.add(edgeKey(path[i], path[i + 1]));
    }

    for (const [key, line] of roadEls) line.classList.toggle("is-route", legs.has(key));

    for (const [name, g] of nodeEls) {
      const isStart = name === startSel.value;
      const isEnd = !isStart && name === endSel.value;
      g.classList.toggle("is-start", isStart);
      g.classList.toggle("is-end", isEnd);
      g.classList.toggle("is-route", onRoute.has(name) && !isStart && !isEnd);
      g.setAttribute("aria-label", isStart ? `${name}, start` : isEnd ? `${name}, destination` : name);
    }
  }

  /* ------------------------------------------------------------------
   * Results
   * ---------------------------------------------------------------- */
  let routeShown = false;

  function showPlaceholder() {
    routeShown = false;
    resultBox.replaceChildren(
      h("p", "placeholder", "Select a start point and a destination to see the route.")
    );
  }

  function showError(message) {
    routeShown = false;
    updateMap(null);
    resultBox.replaceChildren(h("p", "message message-error", message));
    resultBox.firstChild.setAttribute("role", "alert");
  }

  function metric(label, value) {
    return h("div", "metric", h("dt", "", label), h("dd", "", value));
  }

  function showRoute() {
    const start = startSel.value;
    const end = endSel.value;
    if (!start || !end) return showError("Select both a start point and a destination.");
    if (start === end) return showError("The start and destination are the same. Choose two different locations.");

    const strategy = STRATEGIES[form.elements.strategy.value];
    const route = strategy.run(start, end);
    if (!route) return showError(`No route is available between ${start} and ${end}.`);

    routeShown = true;
    updateMap(route.path);

    const steps = h("ol", "steps");
    for (let i = 0; i < route.path.length - 1; i++) {
      const from = route.path[i];
      const to = route.path[i + 1];
      steps.append(h("li", "", h("span", "", `${from} \u2192 ${to}`), h("span", "step-dist", `${legDistance(from, to)} m`)));
    }

    resultBox.replaceChildren(
      h("h3", "", "Route"),
      h("p", "method", `${strategy.label} \u00b7 ${strategy.method}`),
      h("dl", "metrics",
        metric("Total distance", `${route.distance} m`),
        metric("Road segments", String(route.path.length - 1))
      ),
      steps
    );
  }

  /* ------------------------------------------------------------------
   * Interaction
   * ---------------------------------------------------------------- */
  function selectPlace(name) {
    if (!startSel.value || endSel.value) {
      startSel.value = name; // begin a new selection
      endSel.value = "";
      showPlaceholder();
      updateMap(null);
    } else if (name !== startSel.value) {
      endSel.value = name;
      showRoute();
    }
  }

  function populate(select, prompt) {
    select.add(new Option(prompt, ""));
    for (const name of Object.keys(PLACES)) select.add(new Option(name, name));
  }

  function clearAll() {
    startSel.value = "";
    endSel.value = "";
    form.elements.strategy.value = "distance";
    showPlaceholder();
    updateMap(null);
  }

  populate(startSel, "Select start");
  populate(endSel, "Select destination");
  buildMap();
  showPlaceholder();
  updateMap(null);

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    showRoute();
  });

  form.addEventListener("change", (event) => {
    if (event.target.name === "strategy") {
      if (routeShown) showRoute();
    } else {
      showPlaceholder();
      updateMap(null);
    }
  });

  clearBtn.addEventListener("click", clearAll);
})();