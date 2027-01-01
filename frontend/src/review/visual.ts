// Reads the static geometry of an SVG drawing for review. The markup is parsed as XML and never
// rendered or fetched. Measurements come from element geometry only; text on the drawing is reported
// separately as what the author wrote. Anything not evaluated is marked unverified, not measured.

export interface VisualPassage { location: string; text: string }

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_TAGS = 20_000;
const MAX_DEPTH = 64;
const MAX_SHAPES = 800;
const MAX_LABELS = 400;
const MAX_SEGMENTS = 4000;
const MAX_LABEL_CHARS = 300;
const SVG_NS = "http://www.w3.org/2000/svg";

const NUMBER = "[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?";
const MM_PER_UNIT: Record<string, number> = { mm: 1, cm: 10, q: 0.25, in: 25.4, pt: 25.4 / 72, pc: 25.4 / 6 };

const SHAPES = new Set(["rect", "line", "path", "polyline", "polygon", "circle", "ellipse"]);
// Their content is not drawn where it is written.
const UNDRAWN = new Set(["defs", "clipPath", "mask", "symbol", "pattern", "marker", "linearGradient", "radialGradient",
  "filter", "title", "desc", "metadata", "style"]);
const ACTIVE = new Set(["script", "foreignObject", "animate", "animateTransform", "animateMotion", "set", "handler", "listener", "iframe"]);
const PAINT_PROPERTIES = new Set(["fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-dasharray",
  "stroke-miterlimit", "opacity", "fill-opacity", "stroke-opacity", "display", "visibility", "font", "font-family", "font-size",
  "font-weight", "font-style", "text-anchor", "dominant-baseline", "color", "vector-effect", "shape-rendering"]);

type Point = [number, number];
type Segment = [Point, Point];
interface Box { left: number; top: number; right: number; bottom: number }
/** Millimetres on the page for one user unit along each axis. */
interface Scale { x: number; y: number }

interface State {
  fill: string;
  stroke: string;
  strokeWidth: string;
  fillOpacity: string;
  strokeOpacity: string;
  fontSize: string;
  visibility: string;
  dx: number;
  dy: number;
  doubts: string[];
}

interface Shape { name: string; fact: string; box?: Box; segments: Segment[]; doubts: string[] }
interface Label { name: string; text: string; anchor?: Point; doubts: string[] }

function round(value: number): string {
  return String(Math.round(value * 100) / 100 || 0);
}

function numeric(value: string): number | undefined {
  if (!new RegExp(`^\\s*${NUMBER}\\s*$`).test(value)) return undefined;
  const result = Number(value);
  return Math.abs(result) <= 1e9 ? result : undefined;
}

function attribute(el: Element, name: string): string | undefined {
  return Array.from(el.attributes).find(item => item.name === name)?.value;
}

function decode(bytes: Uint8Array): string {
  if (bytes.length > MAX_BYTES) throw RangeError("The SVG drawing is larger than 2 MB.");
  let text = "";
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw Error("The SVG drawing is not valid UTF-8 text.");
  }
  if (text.includes("\u0000")) throw Error("The SVG drawing is not valid UTF-8 text.");
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw Error("SVG document type and entity declarations are not accepted.");
  if (/<\?xml-stylesheet/i.test(text)) throw Error("The SVG links an external stylesheet, which is not accepted.");
  let tags = 0;
  for (let at = text.indexOf("<"); at >= 0; at = text.indexOf("<", at + 1)) {
    if (++tags > MAX_TAGS * 2) throw RangeError("The SVG drawing has too many elements to inspect.");
  }
  return text;
}

function checkCss(css: string) {
  if (css.includes("\\") || /@import|image-set\s*\(|src\s*\(/i.test(css) || /url\((?!\s*["']?#)/i.test(css)) {
    throw Error("The SVG refers to external or obscured style resources, which are not accepted.");
  }
}

/** Rejects active or external content anywhere in the file, drawn or not. */
function screen(root: Element): { stylesheet: boolean } {
  let count = 0;
  let stylesheet = false;
  const pending: [Element, number][] = [[root, 0]];
  while (pending.length) {
    const [el, depth] = pending.pop()!;
    if (++count > MAX_TAGS) throw RangeError("The SVG drawing has too many elements to inspect.");
    if (depth > MAX_DEPTH) throw RangeError("The SVG drawing is nested too deeply to inspect.");
    if (ACTIVE.has(el.localName)) throw Error(`The SVG contains <${el.localName}>. Only static drawings are accepted.`);
    for (const item of Array.from(el.attributes)) {
      const name = item.name.toLowerCase();
      if (name.startsWith("on")) throw Error("The SVG contains an event handler. Only static drawings are accepted.");
      if (name === "xml:base") throw Error("The SVG changes its resource base, which is not accepted.");
      if ((name === "href" || name.endsWith(":href") || name === "src") && !item.value.startsWith("#")) {
        throw Error("The SVG refers to an external or embedded resource, which is not accepted.");
      }
      if (name === "style" || /url\s*\(/i.test(item.value)) checkCss(item.value);
    }
    if (el.localName === "style") {
      stylesheet = true;
      checkCss(el.textContent ?? "");
    }
    for (const child of Array.from(el.children)) pending.push([child, depth + 1]);
  }
  return { stylesheet };
}

function declarations(el: Element): Map<string, string> {
  const result = new Map<string, string>();
  for (const part of (attribute(el, "style") ?? "").split(";")) {
    const colon = part.indexOf(":");
    if (colon < 0) continue;
    result.set(part.slice(0, colon).trim().toLowerCase(), part.slice(colon + 1).replace(/!\s*important/i, "").trim());
  }
  return result;
}

function translation(value: string): Point | undefined {
  if (value.length > 500) return undefined;
  const one = `translate\\(\\s*(${NUMBER})(?:(?:\\s*,\\s*|\\s+)(${NUMBER}))?\\s*\\)`;
  if (!new RegExp(`^\\s*(?:${one}[\\s,]*)*$`).test(value)) return undefined;
  let x = 0;
  let y = 0;
  for (const match of value.matchAll(new RegExp(one, "g"))) {
    x += Number(match[1]);
    y += Number(match[2] ?? 0);
  }
  return Math.abs(x) <= 1e9 && Math.abs(y) <= 1e9 ? [x, y] : undefined;
}

/** The inherited state at an element, or null when it and its children are not displayed. */
function inherit(el: Element, parent: State): State | null {
  const style = declarations(el);
  const read = (name: string) => (style.get(name) ?? attribute(el, name))?.trim().toLowerCase();
  const opacity = read("opacity");
  if (read("display") === "none" || (opacity !== undefined && parseFloat(opacity) <= 0)) return null;

  const state = { ...parent, doubts: [...parent.doubts] };
  const keys = { fill: "fill", stroke: "stroke", strokeWidth: "stroke-width", fillOpacity: "fill-opacity",
    strokeOpacity: "stroke-opacity", fontSize: "font-size", visibility: "visibility" } as const;
  for (const [key, name] of Object.entries(keys) as [keyof typeof keys, string][]) {
    const value = read(name);
    if (value !== undefined && value !== "inherit") state[key] = value;
  }
  const doubt = (reason: string) => { if (!state.doubts.includes(reason)) state.doubts.push(reason); };
  for (const name of style.keys()) {
    if (!PAINT_PROPERTIES.has(name)) doubt(`style property ${/^[\w-]{1,30}$/.test(name) ? name : "with an unusual name"} is not evaluated`);
  }
  for (const name of ["clip-path", "mask", "filter"]) {
    const value = read(name);
    if (value !== undefined && value !== "none") doubt(`${name} is not evaluated`);
  }
  const transform = attribute(el, "transform");
  if (transform !== undefined) {
    const moved = translation(transform);
    if (moved) {
      state.dx += moved[0];
      state.dy += moved[1];
    } else doubt("transform other than translate is not evaluated");
  }
  return state;
}

function painted(paint: string, opacity: string): boolean {
  return paint !== "none" && paint !== "transparent" && !(parseFloat(opacity) <= 0)
    && !/^#(?:[0-9a-f]{3}0|[0-9a-f]{6}00)$|^(?:rgba|hsla)\(.*[,/]\s*0(?:\.0*)?%?\s*\)$/.test(paint);
}

function isVisible(state: State, filled: boolean): boolean {
  if (state.visibility === "hidden" || state.visibility === "collapse") return false;
  return (filled && painted(state.fill, state.fillOpacity))
    || (painted(state.stroke, state.strokeOpacity) && !(parseFloat(state.strokeWidth) <= 0));
}

function boxOf(points: Point[]): Box {
  return points.reduce<Box>((box, [x, y]) => ({ left: Math.min(box.left, x), top: Math.min(box.top, y),
    right: Math.max(box.right, x), bottom: Math.max(box.bottom, y) }),
  { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity });
}

function edges(points: Point[], closed: boolean): Segment[] {
  const result: Segment[] = points.slice(1).map((point, index) => [points[index], point]);
  if (closed && points.length > 2) result.push([points[points.length - 1], points[0]]);
  return result;
}

const corners = (box: Box): Point[] => [[box.left, box.top], [box.right, box.top], [box.right, box.bottom], [box.left, box.bottom]];

/** Straight-line path commands only. Returns undefined for curves, arcs or malformed data. */
function pathRuns(d: string): { points: Point[]; closed: boolean }[] | undefined {
  if (d.length > 100_000) return undefined;
  const tokens = d.match(new RegExp(`[A-Za-z]|${NUMBER}|[^\\s,]`, "g")) ?? [];
  const runs: { points: Point[]; closed: boolean }[] = [];
  let run: { points: Point[]; closed: boolean } | undefined;
  let command = "";
  let current: Point = [0, 0];
  let start: Point = [0, 0];
  let index = 0;
  const next = () => index < tokens.length ? numeric(tokens[index++]) : undefined;
  while (index < tokens.length) {
    if (/^[A-Za-z]$/.test(tokens[index])) command = tokens[index++];
    else if (!command || command === "Z" || command === "z") return undefined;
    const kind = command.toUpperCase();
    if (!"MLHVZ".includes(kind) || (!runs.length && !run && kind !== "M")) return undefined;
    if (kind === "Z") {
      if (run) run.closed = true;
      run = undefined;
      current = start;
      continue;
    }
    const relative = command !== kind;
    let [x, y] = current;
    if (kind !== "V") {
      const value = next();
      if (value === undefined) return undefined;
      x = relative ? x + value : value;
    }
    if (kind !== "H") {
      const value = next();
      if (value === undefined) return undefined;
      y = relative ? y + value : value;
    }
    if (kind === "M") {
      start = [x, y];
      run = { points: [start], closed: false };
      runs.push(run);
      // Further coordinate pairs after a move are lines.
      command = relative ? "l" : "L";
    } else {
      if (!run) {
        run = { points: [current], closed: false };
        runs.push(run);
      }
      run.points.push([x, y]);
    }
    current = [x, y];
  }
  return runs.filter(item => item.points.length > 1);
}

function length([[x1, y1], [x2, y2]]: Segment, scale?: Scale): number {
  return Math.hypot((x2 - x1) * (scale?.x ?? 1), (y2 - y1) * (scale?.y ?? 1));
}

function measure(value: number, units: string, mm: number | undefined): string {
  return `${round(value)} ${units}` + (mm === undefined ? "" : ` (${round(mm)} mm on the page)`);
}

function size(box: Box, scale?: Scale): string {
  const width = box.right - box.left;
  const height = box.bottom - box.top;
  return `width ${measure(width, "units", scale && width * scale.x)}, height ${measure(height, "units", scale && height * scale.y)}, `
    + `x ${round(box.left)} to ${round(box.right)}, y ${round(box.top)} to ${round(box.bottom)}`;
}

function segmentFact(segment: Segment, scale?: Scale): string {
  const [[x1, y1], [x2, y2]] = segment;
  const direction = y1 === y2 ? "horizontal" : x1 === x2 ? "vertical" : "diagonal";
  return `${direction} from (${round(x1)}, ${round(y1)}) to (${round(x2)}, ${round(y2)}), length `
    + measure(length(segment), "units", scale && length(segment, scale));
}

/** Geometry of one element in root user units, null when it draws nothing, or a reason it cannot be measured. */
function geometry(el: Element, state: State, scale?: Scale): Omit<Shape, "name" | "doubts"> | string | null {
  let unreadable = false;
  const value = (name: string, fallback = 0) => {
    const raw = attribute(el, name);
    if (raw === undefined) return fallback;
    const result = numeric(raw);
    if (result === undefined) unreadable = true;
    return result ?? 0;
  };
  const move = ([x, y]: Point): Point => [x + state.dx, y + state.dy];
  const percent = "a size or position uses units, percentages or values that are not evaluated";
  const kind = el.localName;

  if (kind === "rect") {
    const [x, y, width, height] = [value("x"), value("y"), value("width"), value("height")];
    if (unreadable) return percent;
    if (width <= 0 || height <= 0) return null;
    const box = boxOf([move([x, y]), move([x + width, y + height])]);
    const rounded = attribute(el, "rx") !== undefined || attribute(el, "ry") !== undefined ? " with rounded corners" : "";
    return { fact: `Rectangle${rounded}: ${size(box, scale)}`, box, segments: edges(corners(box), true) };
  }
  if (kind === "line") {
    const segment: Segment = [move([value("x1"), value("y1")]), move([value("x2"), value("y2")])];
    if (unreadable) return percent;
    if (length(segment) === 0) return null;
    return { fact: `Line: ${segmentFact(segment, scale)}`, box: boxOf(segment), segments: [segment] };
  }
  if (kind === "circle" || kind === "ellipse") {
    const rx = value(kind === "circle" ? "r" : "rx");
    const ry = kind === "circle" ? rx : value("ry");
    const [cx, cy] = [value("cx"), value("cy")];
    if (unreadable) return percent;
    if (rx <= 0 || ry <= 0) return null;
    const box = boxOf([move([cx - rx, cy - ry]), move([cx + rx, cy + ry])]);
    return { fact: `${kind === "circle" ? "Circle" : "Ellipse"} bounds: ${size(box, scale)}`, box, segments: edges(corners(box), true) };
  }

  let runs: { points: Point[]; closed: boolean }[] | undefined;
  if (kind === "path") {
    runs = pathRuns(attribute(el, "d") ?? "");
    if (!runs) return "path has curves, arcs or unreadable data, so it is not measured";
  } else {
    const raw = (attribute(el, "points") ?? "").trim();
    const numbers = raw.length > 100_000 ? [undefined] : (raw ? raw.split(/[\s,]+/).map(numeric) : []);
    if (numbers.length % 2 || numbers.some(item => item === undefined)) return "point list is unreadable";
    const points: Point[] = [];
    for (let at = 0; at < numbers.length; at += 2) points.push([numbers[at]!, numbers[at + 1]!]);
    runs = points.length > 1 ? [{ points, closed: kind === "polygon" }] : [];
  }
  const moved = runs.map(run => ({ points: run.points.map(move), closed: run.closed }));
  const segments = moved.flatMap(run => edges(run.points, run.closed)).filter(segment => length(segment) > 0);
  if (!segments.length) return null;
  if (segments.length > MAX_SEGMENTS) return "too many segments to measure";
  const box = boxOf(segments.flat());
  const title = kind === "path" ? "Path" : kind === "polygon" ? "Polygon" : "Polyline";
  const closed = moved.every(run => run.closed) ? "closed" : "not fully closed";
  const detail = segments.length <= 8 ? " Segments: " + segments.map(segment => segmentFact(segment, scale)).join("; ") + "." : "";
  return { fact: `${title} (straight segments: ${segments.length}, ${closed}): bounds ${size(box, scale)}.${detail}`, box, segments };
}

interface Page { facts: string; view?: Box; scale?: Scale }

function page(root: Element): Page {
  const width = attribute(root, "width");
  const height = attribute(root, "height");
  const viewBox = attribute(root, "viewBox");
  const shown = (value: string | undefined) => value === undefined ? "not set" : JSON.stringify(value.slice(0, 40));
  let facts = `SVG page: declared width ${shown(width)}, height ${shown(height)}, viewBox ${shown(viewBox)}.`;

  const numbers = viewBox?.trim().split(/[\s,]+/).map(numeric);
  const view = numbers?.length === 4 && numbers.every(item => item !== undefined) && numbers[2]! > 0 && numbers[3]! > 0
    ? { left: numbers[0]!, top: numbers[1]!, right: numbers[0]! + numbers[2]!, bottom: numbers[1]! + numbers[3]! } : undefined;

  const millimetres = (value: string | undefined) => {
    const match = new RegExp(`^\\s*(${NUMBER})(mm|cm|q|in|pt|pc)\\s*$`, "i").exec(value ?? "");
    const result = match ? Number(match[1]) * MM_PER_UNIT[match[2].toLowerCase()] : 0;
    return result > 0 && result <= 1e9 ? result : undefined;
  };
  const pageWidth = millimetres(width);
  const pageHeight = millimetres(height);
  let scale: Scale | undefined;
  if (view && pageWidth && pageHeight) {
    const x = pageWidth / (view.right - view.left);
    const y = pageHeight / (view.bottom - view.top);
    const aspect = attribute(root, "preserveAspectRatio")?.trim();
    if (aspect === "none" || Math.abs(x - y) <= Math.max(x, y) * 0.001) scale = { x, y };
  }
  facts += scale
    ? ` Page is ${round(pageWidth!)} mm by ${round(pageHeight!)} mm; one unit is ${Math.round(scale.x * 10000) / 10000} mm across and `
      + `${Math.round(scale.y * 10000) / 10000} mm down. Millimetres are sizes on the page, not real-world sizes.`
    : " Millimetre sizes are not inferred: this needs a width and height in physical units and a viewBox of the same shape.";
  return { facts, view: view ?? undefined, scale };
}

function distance([px, py]: Point, [[x1, y1], [x2, y2]]: Segment, scale?: Scale): number {
  const sx = scale?.x ?? 1;
  const sy = scale?.y ?? 1;
  const [dx, dy, ax, ay] = [(x2 - x1) * sx, (y2 - y1) * sy, (px - x1) * sx, (py - y1) * sy];
  const t = Math.max(0, Math.min(1, (ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(ax - t * dx, ay - t * dy);
}

function near(anchor: Point, shapes: Shape[], scale?: Scale): string {
  let best: { name: string; distance: number } | undefined;
  let inside: { name: string; area: number } | undefined;
  for (const shape of shapes) {
    if (shape.doubts.length || !shape.box) continue;
    for (const segment of shape.segments) {
      const found = distance(anchor, segment, scale);
      if (!best || found < best.distance) best = { name: shape.name, distance: found };
    }
    const { left, top, right, bottom } = shape.box;
    const area = (right - left) * (bottom - top);
    if (area > 0 && anchor[0] > left && anchor[0] < right && anchor[1] > top && anchor[1] < bottom && (!inside || area < inside.area)) {
      inside = { name: shape.name, area };
    }
  }
  if (!best) return "No measured shape to relate it to.";
  return `Nearest measured outline: ${best.name}, ${round(best.distance)} ${scale ? "mm on the page" : "units"} from the anchor.`
    + (inside ? ` The anchor is inside the bounds of ${inside.name}.` : "");
}

/** Factual passages for one static SVG drawing: the page, each visible shape, then each visible label. */
export function inspectSvg(bytes: Uint8Array): VisualPassage[] {
  const doc = new DOMParser().parseFromString(decode(bytes), "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw Error("The SVG drawing is not readable XML.");
  const root = doc.documentElement;
  if (root.localName !== "svg" || attribute(root, root.nodeName?.startsWith("svg:") ? "xmlns:svg" : "xmlns") !== SVG_NS) {
    throw Error("The file is not an SVG drawing with the SVG namespace.");
  }
  const { stylesheet } = screen(root);
  const { facts, view, scale } = page(root);

  const shapes: Shape[] = [];
  const labels: Label[] = [];
  const ordinals = new Map<string, number>();
  const skipped = new Set<string>();
  let hidden = 0;
  let segments = 0;

  const offPage = (box: Box) => view !== undefined
    && (box.right < view.left || box.left > view.right || box.bottom < view.top || box.top > view.bottom);
  const clipped = (box: Box) => view !== undefined
    && (box.left < view.left || box.right > view.right || box.top < view.top || box.bottom > view.bottom);

  // Ordinals count every element of a tag in document order, so a location can be found in the source.
  function visit(el: Element, parent: State | null, undrawn: boolean, isRoot: boolean) {
    const tag = el.localName;
    const ordinal = (ordinals.get(tag) ?? 0) + 1;
    ordinals.set(tag, ordinal);
    const id = attribute(el, "id");
    const name = `${tag} ${ordinal}` + (id && /^[\w.-]{1,40}$/.test(id) ? ` (id ${id})` : "");

    const foreign = el.namespaceURI !== undefined && el.namespaceURI !== SVG_NS;
    const state = parent && !undrawn && !foreign && !UNDRAWN.has(tag) ? inherit(el, parent) : null;
    const drawable = SHAPES.has(tag) || tag === "text";
    if (!state && drawable && !foreign) hidden++;

    if (state) {
      if (tag === "use" || tag === "image") skipped.add(`<${tag}> content`);
      else if (tag === "svg" && !isRoot) skipped.add("nested <svg> content");
      else if (tag === "switch") skipped.add("<switch> alternatives");
      else if (tag === "text") label(el, state, name);
      else if (SHAPES.has(tag)) shape(el, state, name);
      else if (tag !== "svg" && tag !== "g" && tag !== "a") skipped.add("unrecognised elements");
    }
    const container = isRoot || tag === "g" || tag === "a";
    for (const child of Array.from(el.children)) visit(child, container ? state : null, undrawn || !container, false);
  }

  function shape(el: Element, state: State, name: string) {
    if (!isVisible(state, el.localName !== "line")) {
      hidden++;
      return;
    }
    const found = geometry(el, state, state.doubts.length || stylesheet ? undefined : scale);
    if (found === null) return;
    if (shapes.length >= MAX_SHAPES) {
      skipped.add(`shapes after the first ${MAX_SHAPES}`);
      return;
    }
    const doubts = [...state.doubts];
    if (/url\(/.test(state.fill + state.stroke)) doubts.push("gradient or pattern paint is not evaluated");
    if (typeof found === "string") {
      shapes.push({ name, fact: `A <${el.localName}> element is present.`, segments: [], doubts: [...doubts, found] });
      return;
    }
    if (found.box && !doubts.length) {
      if (offPage(found.box)) {
        hidden++;
        return;
      }
      if (clipped(found.box)) doubts.push("it extends beyond the viewBox, so part may not be visible");
    }
    segments += found.segments.length;
    if (segments > MAX_SEGMENTS) throw RangeError("The SVG drawing has too many segments to inspect.");
    shapes.push({ name, ...found, doubts });
  }

  function label(el: Element, state: State, name: string) {
    const parts: string[] = [];
    const doubts = [...state.doubts];
    let moved = false;
    // Hidden runs are left out of the text rather than reported as written on the drawing.
    function collect(node: Element, current: State) {
      const children = Array.from(node.children);
      if (!children.length) {
        if (isVisible(current, true) && parseFloat(current.fontSize) !== 0) parts.push(node.textContent ?? "");
        return;
      }
      // Mixed text and runs: only the whole string is available in order.
      let visibleRuns = 0;
      for (const child of children) {
        const next = child.localName === "tspan" || child.localName === "a" ? inherit(child, current) : null;
        if (next && isVisible(next, true) && parseFloat(next.fontSize) !== 0) visibleRuns++;
        if (["x", "y", "dx", "dy", "rotate"].some(key => attribute(child, key) !== undefined)) moved = true;
        for (const reason of next?.doubts ?? []) if (!doubts.includes(reason)) doubts.push(reason);
        if (child.localName === "textPath") doubts.push("text along a path is not evaluated");
      }
      if (visibleRuns === children.length && isVisible(current, true) && parseFloat(current.fontSize) !== 0) {
        parts.push(node.textContent ?? "");
      } else {
        doubts.push("some text runs are hidden or unsupported, so only separately visible runs are quoted");
        for (const child of children) {
          const next = child.localName === "tspan" || child.localName === "a" ? inherit(child, current) : null;
          if (next) collect(child, next);
        }
      }
    }
    collect(el, state);
    const text = parts.join(" ").replace(/\s+/g, " ").trim();
    if (!text) {
      hidden++;
      return;
    }
    if (labels.length >= MAX_LABELS) {
      skipped.add(`labels after the first ${MAX_LABELS}`);
      return;
    }
    const x = numeric(attribute(el, "x") ?? "0");
    const y = numeric(attribute(el, "y") ?? "0");
    const shifted = moved || attribute(el, "dx") !== undefined || attribute(el, "dy") !== undefined || attribute(el, "rotate") !== undefined;
    const anchor: Point | undefined = x === undefined || y === undefined || shifted || state.doubts.length
      ? undefined : [x + state.dx, y + state.dy];
    if (anchor && view && (anchor[0] < view.left || anchor[0] > view.right || anchor[1] < view.top || anchor[1] > view.bottom)) {
      doubts.push("its anchor is outside the viewBox, so it may not be visible");
    }
    labels.push({ name, text: text.length > MAX_LABEL_CHARS ? text.slice(0, MAX_LABEL_CHARS) + "..." : text, anchor, doubts });
  }

  visit(root, { fill: "black", stroke: "none", strokeWidth: "1", fillOpacity: "1", strokeOpacity: "1", fontSize: "16",
    visibility: "visible", dx: 0, dy: 0, doubts: stylesheet ? ["a stylesheet is present and is not evaluated"] : [] }, false, true);

  const mark = (doubts: string[]) => doubts.length ? `Unverified (${[...new Set(doubts)].join("; ")}). ` : "";
  const notes = [`Measured or listed shapes: ${shapes.length}. Text labels: ${labels.length}. Hidden, undrawn or off-page elements left out: ${hidden}.`];
  if (!shapes.length) notes.push("No visible drawn geometry was found.");
  if (skipped.size) notes.push(`Not inspected: ${[...skipped].join(", ")}.`);
  notes.push("Static inspection only: overlap, colour contrast, fonts and text extents are not checked.");

  return [
    { location: "Drawing page", text: `${facts}\n${notes.join("\n")}` },
    ...shapes.map(item => ({
      location: `Drawing geometry: ${item.name}`,
      // Declared numbers of an unverified shape are not where or how large it renders.
      text: `${mark(item.doubts)}${item.doubts.length ? "Declared geometry only. " : "Geometry. "}${item.fact}`,
    })),
    ...labels.map(item => ({
      location: `Drawing label: ${item.name}`,
      text: `${mark(item.doubts)}Label text (written by the author, not a measurement): ${JSON.stringify(item.text)}. `
        + (item.anchor ? `Anchor at (${round(item.anchor[0])}, ${round(item.anchor[1])}). ${near(item.anchor, shapes, scale)}`
          : "Its position is not computed."),
    })),
  ];
}
