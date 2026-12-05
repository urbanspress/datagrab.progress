// Render self-contained, two-dimensional Lottie vector layers as SVG.
// Read only drawing data. Expressions, external assets and fonts are never loaded.
let nextGradient = 0;

function appendSVG(doc, parent, tag) {
  const element = doc.createElementNS("http://www.w3.org/2000/svg", tag);
  parent.appendChild(element);
  return element;
}

export function parseIconAnimation(text) {
  const animation = JSON.parse(text);
  const { w, h, ip, op, fr, layers, assets = [] } = animation ?? {};
  if (!Array.isArray(layers) || !Array.isArray(assets) ||
      ![w, h, ip, op, fr].every(Number.isFinite) ||
      w <= 0 || h <= 0 || w > 8192 || h > 8192 || fr <= 0 || fr > 240 || op <= ip) {
    throw new Error("Choose a valid Lottie animation.");
  }
  let nodes = 0;
  function checkSize(value, depth) {
    if (++nodes > 50000 || depth > 50) throw new Error("This Lottie icon is too complex.");
    if (value && typeof value === "object") {
      for (const item of Object.values(value)) checkSize(item, depth + 1);
    }
  }
  checkSize(animation, 0);
  const compositions = new Map(assets.filter((asset) => Array.isArray(asset?.layers)).map((asset) => [asset.id, asset.layers]));
  let budget = 1500;
  function compileLayers(entries, depth) {
    return entries.slice().reverse().flatMap((layer) => {
      if (--budget < 0 || depth > 12) throw new Error("This Lottie icon is too complex.");
      if (layer?.ddd || layer?.hd) return [];
      if (layer?.ty === 4 && Array.isArray(layer.shapes)) {
        const mount = compileShapes(layer.shapes, depth);
        return mount ? [{ layer, mount }] : [];
      }
      const nested = layer?.ty === 0 && compositions.get(layer.refId);
      if (!nested) return [];
      const compiled = compileLayers(nested, depth + 1);
      return compiled.length ? [{ layer, mount: (doc, parent, defs) => mountLayers(doc, parent, defs, compiled) }] : [];
    });
  }
  function compileShapes(items, depth) {
    if (depth > 12) throw new Error("This Lottie icon is too complex.");
    const paths = [];
    const paints = [];
    const groups = [];
    let transform;
    for (const shape of items) {
      if (--budget < 0) throw new Error("This Lottie icon is too complex.");
      if (!shape || shape.hd) continue;
      if (shape.ty === "gr" && Array.isArray(shape.it)) {
        const draw = compileShapes(shape.it, depth + 1);
        if (draw) groups.push(draw);
      }
      if (["sh", "el", "rc", "sr"].includes(shape.ty)) paths.push(shape);
      if (["fl", "st", "gf", "gs"].includes(shape.ty)) paints.push(shape);
      if (shape.ty === "tr") transform = shape;
    }
    if (!groups.length && !(paths.length && paints.length)) return null;
    groups.reverse();
    paints.reverse();
    return (doc, parent, defs) => {
      const group = appendSVG(doc, parent, "g");
      const renderGroups = groups.map((mount) => mount(doc, group, defs));
      const renderPaints = paths.length ? paints.map((paint) => mountPaint(doc, group, defs, paint)) : [];
      return (frame, opacity) => {
        const layerOpacity = opacity * applyTransform(group, transform, frame);
        for (const render of renderGroups) render(frame, layerOpacity);
        if (!renderPaints.length) return;
        const data = paths.map((shape) => pathData(shape, frame)).join(" ");
        for (const render of renderPaints) render(data, frame, layerOpacity);
      };
    };
  }
  const compiled = compileLayers(layers, 0);
  if (!compiled.length) throw new Error("This Lottie icon needs a self-contained vector layer.");
  return { w, h, ip, op, fr, mount: (doc, svg, defs) => mountLayers(doc, svg, defs, compiled) };
}

function mountLayers(doc, parent, defs, layers) {
  const renders = layers.map(({ layer, mount }) => {
    const group = appendSVG(doc, parent, "g");
    const render = mount(doc, group, defs);
    return (frame, opacity) => {
      const visible = frame >= (layer.ip ?? -Infinity) && frame < (layer.op ?? Infinity);
      group.setAttribute("display", visible ? "inline" : "none");
      if (!visible) return;
      const local = (frame - (layer.st || 0)) / (layer.sr || 1);
      render(local, opacity * applyTransform(group, layer.ks, local));
    };
  });
  return (frame, opacity) => {
    for (const render of renders) render(frame, opacity);
  };
}

function interpolate(start, end, progress) {
  if (typeof start === "number" && typeof end === "number") return start + (end - start) * progress;
  if (Array.isArray(start) && Array.isArray(end)) return start.map((item, index) => interpolate(item, end[index], progress));
  if (start?.v && end?.v) {
    return { c: start.c, v: interpolate(start.v, end.v, progress),
      i: interpolate(start.i, end.i, progress), o: interpolate(start.o, end.o, progress) };
  }
  return start;
}

function valueAt(property, frame, fallback) {
  if (!property) return fallback;
  if (property.s === true) return [valueAt(property.x, frame, 0), valueAt(property.y, frame, 0)];
  const keys = property.k;
  if (keys == null) return fallback;
  if (!Array.isArray(keys) || !Number.isFinite(keys[0]?.t)) return keys;
  let index = keys.findIndex((key) => key?.t > frame) - 1;
  if (index === -2) index = keys.length - 1;
  const key = keys[Math.max(0, index)];
  const next = keys[index + 1];
  const start = key.s ?? keys[index - 1]?.e ?? keys[index - 1]?.s ?? fallback;
  if (index < 0 || !next || key.h === 1 || next.t <= key.t) return start;
  const progress = (frame - key.t) / (next.t - key.t);
  let eased = progress;
  if (key.o && key.i) {
    const coordinate = (value) => Number(Array.isArray(value) ? value[0] : value);
    const curve = (x, a, b) => 3 * (1 - x) ** 2 * x * a + 3 * (1 - x) * x ** 2 * b + x ** 3;
    const [x1, x2, y1, y2] = [key.o.x, key.i.x, key.o.y, key.i.y].map(coordinate);
    if ([x1, x2, y1, y2].every(Number.isFinite)) {
      let low = 0;
      let high = 1;
      for (let step = 0; step < 10; step++) {
        const mid = (low + high) / 2;
        if (curve(mid, x1, x2) < progress) low = mid;
        else high = mid;
      }
      eased = curve((low + high) / 2, y1, y2);
    }
  }
  return interpolate(start, key.e ?? next.s ?? start, eased);
}

function point(value) {
  return Array.isArray(value) ? [numeric(value[0]), numeric(value[1])] : [0, 0];
}

function numeric(value, fallback = 0) {
  const number = Array.isArray(value) ? value[0] : value;
  return Number.isFinite(number) ? Math.max(-100000, Math.min(number, 100000)) : fallback;
}

function alpha(value) {
  return Math.max(0, Math.min(numeric(value, 100) / 100, 1));
}

function applyTransform(group, transform, frame) {
  if (!transform) return 1;
  const [x, y] = point(valueAt(transform.p, frame));
  const [ax, ay] = point(valueAt(transform.a, frame));
  const [sx, sy] = point(valueAt(transform.s, frame, [100, 100]));
  const degrees = numeric(valueAt(transform.r ?? transform.rz, frame));
  group.setAttribute("transform", `translate(${x} ${y}) rotate(${degrees}) scale(${sx / 100} ${sy / 100}) translate(${-ax} ${-ay})`);
  return alpha(valueAt(transform.o, frame));
}

function pathData(shape, frame) {
  const [x, y] = point(valueAt(shape.p, frame));
  const [w, h] = point(valueAt(shape.s, frame));
  if (shape.ty === "el" && w > 0 && h > 0) {
    const rx = w / 2;
    const ry = h / 2;
    const sweep = shape.d === 3 ? 0 : 1;
    return `M ${x + rx} ${y} A ${rx} ${ry} 0 0 ${sweep} ${x - rx} ${y} A ${rx} ${ry} 0 0 ${sweep} ${x + rx} ${y} Z`;
  } else if (shape.ty === "rc" && w > 0 && h > 0) {
    const left = x - w / 2;
    const top = y - h / 2;
    const right = left + w;
    const bottom = top + h;
    const radius = Math.max(0, Math.min(numeric(valueAt(shape.r, frame)), w / 2, h / 2));
    const corner = `A ${radius} ${radius} 0 0 1`;
    return [
      `M ${left + radius} ${top} H ${right - radius} ${corner} ${right} ${top + radius}`,
      `V ${bottom - radius} ${corner} ${right - radius} ${bottom}`,
      `H ${left + radius} ${corner} ${left} ${bottom - radius}`,
      `V ${top + radius} ${corner} ${left + radius} ${top} Z`,
    ].join(" ");
  } else if (shape.ty === "sr") {
    const count = Math.max(2, Math.min(180, Math.floor(numeric(valueAt(shape.pt, frame), 5))));
    const outer = numeric(valueAt(shape.or, frame));
    const inner = numeric(valueAt(shape.ir, frame));
    const sides = shape.sy === 1 ? count * 2 : count;
    const rotation = (numeric(valueAt(shape.r, frame)) - 90) * Math.PI / 180;
    const points = [];
    for (let index = 0; index < sides; index++) {
      const angle = rotation + index * 2 * Math.PI / sides;
      const radius = index % 2 && shape.sy === 1 ? inner : outer;
      points.push(`${x + Math.cos(angle) * radius} ${y + Math.sin(angle) * radius}`);
    }
    return `M ${points.join(" L ")} Z`;
  } else if (shape.ty === "sh") {
    const key = valueAt(shape.ks, frame);
    const path = Array.isArray(key) ? key[0] : key;
    if (!Array.isArray(path?.v) || !path.v.length || !Array.isArray(path.i) || !Array.isArray(path.o)) return "";
    const count = Math.min(1000, path.v.length);
    const segments = [`M ${point(path.v[0]).join(" ")}`];
    for (let index = 1; index < count + Number(Boolean(path.c)); index++) {
      const end = index % count;
      const [x1, y1] = point(path.v[index - 1]);
      const [x2, y2] = point(path.v[end]);
      const [dx1, dy1] = point(path.o[index - 1]);
      const [dx2, dy2] = point(path.i[end]);
      segments.push(`C ${x1 + dx1} ${y1 + dy1} ${x2 + dx2} ${y2 + dy2} ${x2} ${y2}`);
    }
    if (path.c) segments.push("Z");
    return segments.join(" ");
  }
  return "";
}

function rgb(r, g, b) {
  return `rgb(${[r, g, b].map((value) => Math.round(Math.max(0, Math.min(numeric(value), 1)) * 255)).join(",")})`;
}

function mountGradient(doc, defs, paint) {
  const radial = paint.t === 2;
  const gradient = appendSVG(doc, defs, radial ? "radialGradient" : "linearGradient");
  const id = `desk-db-lottie-gradient-${++nextGradient}`;
  gradient.setAttribute("id", id);
  gradient.setAttribute("gradientUnits", "userSpaceOnUse");
  const stops = Array.from({ length: Math.min(paint.g.p, 64) }, () => appendSVG(doc, gradient, "stop"));
  return (frame) => {
    const values = valueAt(paint.g.k, frame);
    if (!Array.isArray(values)) return null;
    const [x1, y1] = point(valueAt(paint.s, frame));
    const [x2, y2] = point(valueAt(paint.e, frame));
    const coordinates = radial ? { cx: x1, cy: y1, r: Math.hypot(x2 - x1, y2 - y1) } : { x1, y1, x2, y2 };
    for (const [attr, value] of Object.entries(coordinates)) gradient.setAttribute(attr, value);
    stops.forEach((stop, index) => {
      const [offset, r, g, b] = values.slice(index * 4, index * 4 + 4);
      stop.setAttribute("offset", Math.max(0, Math.min(numeric(offset, 1), 1)));
      stop.setAttribute("stop-color", rgb(r, g, b));
    });
    return `url(#${id})`;
  };
}

function mountPaint(doc, group, defs, paint) {
  const path = appendSVG(doc, group, "path");
  const stroke = paint.ty === "st" || paint.ty === "gs";
  const channel = stroke ? "stroke" : "fill";
  if (stroke) {
    path.setAttribute("fill", "none");
    path.setAttribute("stroke-linecap", ["butt", "round", "square"][paint.lc - 1] || "butt");
    path.setAttribute("stroke-linejoin", ["miter", "round", "bevel"][paint.lj - 1] || "miter");
  } else {
    path.setAttribute("fill-rule", paint.r === 2 ? "evenodd" : "nonzero");
  }
  const gradient = Number.isInteger(paint.g?.p) && paint.g.p > 0 ? mountGradient(doc, defs, paint) : null;
  return (data, frame, opacity) => {
    const color = valueAt(paint.c, frame, [0, 0, 0]);
    const style = gradient?.(frame) ?? (Array.isArray(color) ? rgb(...color.slice(0, 3)) : rgb(0, 0, 0));
    path.setAttribute("d", data);
    path.setAttribute(channel, style);
    path.setAttribute(`${channel}-opacity`, opacity * alpha(valueAt(paint.o, frame)));
    if (stroke) path.setAttribute("stroke-width", Math.max(0, numeric(valueAt(paint.w, frame))));
  };
}

export function playIconAnimation(svg, animation, doc, win, onError) {
  const { w, h, ip, op, fr, mount } = animation;
  svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
  const render = mount(doc, svg, appendSVG(doc, svg, "defs"));
  render(ip, 1);
  const motion = win.matchMedia("(prefers-reduced-motion: reduce)");
  let request;
  let start;
  function stop() {
    if (request !== undefined) win.cancelAnimationFrame(request);
    request = undefined;
    start = undefined;
  }
  function tick(now) {
    start ??= now;
    try {
      render(ip + ((now - start) * fr / 1000) % (op - ip), 1);
      request = win.requestAnimationFrame(tick);
    } catch {
      stop();
      observer.disconnect();
      onError();
    }
  }
  const observer = new win.IntersectionObserver(([entry]) => {
    stop();
    if (entry.isIntersecting && !motion.matches) request = win.requestAnimationFrame(tick);
  });
  observer.observe(svg);
  return () => {
    stop();
    observer.disconnect();
  };
}
