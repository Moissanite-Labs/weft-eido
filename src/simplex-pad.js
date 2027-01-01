/**
 * Barycentric simplex pad (Eido module D1).
 *
 * The mixer blends K = 3 aesthetic presets with weights on the 2-simplex
 * (w_k >= 0, sum w_k = 1). Three independent sliders cannot show that
 * constraint; a triangle can. Every point P inside triangle ABC has unique
 * barycentric coordinates (l_A, l_B, l_C) with P = l_A A + l_B B + l_C C, and
 * those coordinates are exactly the preset weights. Dragging the point is
 * moving through the design space itself.
 */

function checkPoint(p, name) {
  if (!Array.isArray(p) || p.length !== 2 || !p.every((x) => typeof x === "number" && Number.isFinite(x))) {
    throw new TypeError(`${name} must be [x, y] with finite numbers`);
  }
  return p;
}

function checkWeights(w) {
  if (!Array.isArray(w) || w.length === 0 || !w.every((x) => typeof x === "number" && Number.isFinite(x))) {
    throw new TypeError("weights must be a non-empty array of finite numbers");
  }
  return w;
}

/** Barycentric coordinates of p with respect to triangle (a, b, c). Points are [x, y]. */
export function barycentric(p, a, b, c) {
  checkPoint(p, "p");
  checkPoint(a, "a");
  checkPoint(b, "b");
  checkPoint(c, "c");
  // Work with edge vectors, scaled by their largest component, so the
  // degenerate test does not depend on the size of the triangle and large
  // coordinates do not overflow before the test runs.
  const u = [b[0] - a[0], b[1] - a[1]];
  const v = [c[0] - a[0], c[1] - a[1]];
  const scale = Math.max(Math.abs(u[0]), Math.abs(u[1]), Math.abs(v[0]), Math.abs(v[1]));
  if (!(scale > 0) || !Number.isFinite(scale)) throw new Error("degenerate triangle");
  const us = [u[0] / scale, u[1] / scale];
  const vs = [v[0] / scale, v[1] / scale];
  const det = us[0] * vs[1] - us[1] * vs[0];
  const sin = Math.abs(det) / (Math.hypot(us[0], us[1]) * Math.hypot(vs[0], vs[1]));
  if (!(sin >= 1e-12)) throw new Error("degenerate triangle");
  const q = [(p[0] - a[0]) / scale, (p[1] - a[1]) / scale];
  const lb = (q[0] * vs[1] - q[1] * vs[0]) / det;
  const lc = (us[0] * q[1] - us[1] * q[0]) / det;
  const la = 1 - lb - lc;
  if (![la, lb, lc].every(Number.isFinite)) throw new RangeError("point is too far from the triangle");
  return [la, lb, lc];
}

/** Point for weights w (normalised onto the simplex first). */
export function pointFromWeights(w, a, b, c) {
  checkWeights(w);
  if (w.length !== 3) throw new RangeError("weights must have exactly three entries");
  checkPoint(a, "a");
  checkPoint(b, "b");
  checkPoint(c, "c");
  const [la, lb, lc] = projectToSimplex(w);
  return [la * a[0] + lb * b[0] + lc * c[0], la * a[1] + lb * b[1] + lc * c[1]];
}

/** Clamp negatives to zero and renormalise so the weights sum to 1. */
export function projectToSimplex(w) {
  checkWeights(w);
  const v = w.map((x) => Math.max(0, x));
  const top = Math.max(...v);
  if (top === 0) return v.map((_, i) => (i === 0 ? 1 : 0));
  // Divide by the largest entry first, so the sum cannot overflow.
  const scaled = v.map((x) => x / top);
  const s = scaled.reduce((acc, x) => acc + x, 0);
  return scaled.map((x) => x / s);
}

/** Weights for an arbitrary pointer position: points outside the triangle snap to its boundary. */
export function weightsAt(p, a, b, c) {
  return projectToSimplex(barycentric(p, a, b, c));
}

const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * Mount an SVG simplex pad. `labels` are the three vertex names; `onChange`
 * receives normalised weights [wA, wB, wC]. Keyboard: arrow keys move the
 * point by 2% of the triangle height. The handle is { set, get, destroy }:
 * destroy removes the pad and stops it, and set rests after that.
 */
export function mountSimplexPad(container, options) {
  if (!container || typeof container.appendChild !== "function") {
    throw new TypeError("container must be an element");
  }
  if (!options || typeof options !== "object") throw new TypeError("options must be an object");
  const { labels, weights = [1, 0, 0], hues = [], onChange } = options;
  if (!Array.isArray(labels) || labels.length !== 3 || !labels.every((l) => typeof l === "string")) {
    throw new TypeError("labels must be three strings");
  }
  checkWeights(weights);
  if (weights.length !== 3) throw new RangeError("weights must have exactly three entries");
  if (!Array.isArray(hues) || hues.length > 3 || !hues.every((h) => h == null || (typeof h === "number" && Number.isFinite(h)))) {
    throw new TypeError("hues must hold at most three finite numbers");
  }
  if (onChange !== undefined && typeof onChange !== "function") {
    throw new TypeError("onChange must be a function");
  }
  const size = 220;
  const A = [size / 2, 18];
  const B = [16, size - 34];
  const C = [size - 16, size - 34];
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${size} ${size}`);
  svg.setAttribute("class", "simplex-pad");
  svg.setAttribute("role", "slider");
  svg.setAttribute("tabindex", "0");
  svg.setAttribute("aria-label", `Aesthetic blend of ${labels.join(", ")}`);

  const el = (name, attrs) => {
    const n = document.createElementNS(SVG_NS, name);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    svg.appendChild(n);
    return n;
  };

  // Iso-weight guide lines at 1/4, 1/2, 3/4 for each vertex.
  for (const t of [0.25, 0.5, 0.75]) {
    for (const [v, e0, e1] of [[A, B, C], [B, C, A], [C, A, B]]) {
      const p0 = [v[0] * t + e0[0] * (1 - t), v[1] * t + e0[1] * (1 - t)];
      const p1 = [v[0] * t + e1[0] * (1 - t), v[1] * t + e1[1] * (1 - t)];
      el("line", { x1: p0[0], y1: p0[1], x2: p1[0], y2: p1[1], class: "simplex-guide" });
    }
  }
  el("polygon", { points: [A, B, C].map((p) => p.join(",")).join(" "), class: "simplex-edge" });
  const verts = [A, B, C];
  const anchors = ["middle", "start", "end"];
  verts.forEach((v, i) => {
    el("circle", { cx: v[0], cy: v[1], r: 4, class: "simplex-vertex", style: hues[i] != null ? `fill:hsl(${Math.round(hues[i] * 360)},80%,62%)` : "" });
    const t = el("text", { x: v[0], y: i === 0 ? v[1] - 7 : v[1] + 18, "text-anchor": anchors[i], class: "simplex-label" });
    t.textContent = labels[i];
  });
  const spokes = verts.map(() => el("line", { class: "simplex-spoke" }));
  const knob = el("circle", { r: 7, class: "simplex-knob" });

  let current = projectToSimplex(weights);
  const draw = () => {
    const p = pointFromWeights(current, A, B, C);
    knob.setAttribute("cx", p[0]);
    knob.setAttribute("cy", p[1]);
    spokes.forEach((s, i) => {
      s.setAttribute("x1", p[0]);
      s.setAttribute("y1", p[1]);
      s.setAttribute("x2", verts[i][0]);
      s.setAttribute("y2", verts[i][1]);
      s.style.strokeOpacity = (0.15 + 0.85 * current[i]).toFixed(3);
    });
    svg.setAttribute("aria-valuetext", labels.map((l, i) => `${l} ${Math.round(current[i] * 100)}%`).join(", "));
  };
let destroyed = false;
  const set = (w, emit = true, rest = true) => {
    if (destroyed) return;
    checkWeights(w);
    if (w.length !== 3) throw new RangeError("weights must have exactly three entries");
    const next = projectToSimplex(w);
    // A drag outside a vertex, an arrow key into a boundary, and a preset
    // button for the blend already shown all land on the current weights.
    // Drawing and emitting again would only repeat the same state, so those
    // calls rest. A press is intentional and never rests: it repaints and
    // notifies even when it lands on the blend already shown.
    if (rest && next.every((x, i) => x === current[i])) return;
    current = next;
    draw();
    // onChange is a notice, not a gate: a throw from it must not report a
    // move that already happened as a move that failed.
    if (emit && onChange) {
      try { onChange(current.slice()); } catch { /* notice only */ }
    }
  };
  const toLocal = (ev) => {
    const r = svg.getBoundingClientRect();
    if (!(r.width > 0) || !(r.height > 0)) return null;
    return [((ev.clientX - r.left) / r.width) * size, ((ev.clientY - r.top) / r.height) * size];
  };
  let dragging = false;
  svg.addEventListener("pointerdown", (ev) => {
    if (destroyed) return;
    const p = toLocal(ev);
    if (!p) return;
    dragging = true;
    svg.setPointerCapture(ev.pointerId);
    // A press says "this blend" even when it is the blend already shown, so
    // it does not rest the way a move or a key into the same state does.
    set(weightsAt(p, A, B, C), true, false);
  });
  svg.addEventListener("pointermove", (ev) => {
    if (!dragging) return;
    const p = toLocal(ev);
    if (p) set(weightsAt(p, A, B, C));
  });
  const stop = () => {
    dragging = false;
  };
  svg.addEventListener("pointerup", stop);
  svg.addEventListener("pointercancel", stop);
  svg.addEventListener("keydown", (ev) => {
    if (destroyed) return;
    const d = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[ev.key];
    if (!d) return;
    ev.preventDefault();
    const p = pointFromWeights(current, A, B, C);
    const stepPx = (B[1] - A[1]) * 0.02;
    set(weightsAt([p[0] + d[0] * stepPx, p[1] + d[1] * stepPx], A, B, C));
  });
  container.appendChild(svg);
  draw();
  const destroy = () => {
    if (destroyed) return;
    destroyed = true;
    dragging = false;
    svg.remove();
  };
  return { set, get: () => current.slice(), destroy };
}
