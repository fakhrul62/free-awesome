"use strict";

/*
 * SVG engine: turns any icon file into a clean model, then renders that model with edits.
 * Works on a parsed document, never on raw text. The preview, SVG, PNG, WebP and code
 * exports all come from render(), so what you see is what you get.
 */
const SvgEngine = (() => {
  const NS = "http://www.w3.org/2000/svg";
  const XLINK = "http://www.w3.org/1999/xlink";
  const BLACK = "#000000";
  const PAINTS = ["fill", "stroke", "stop-color"];
  const SHAPES = "path,rect,circle,ellipse,line,polyline,polygon,text,use";
  const UNSAFE = "script,foreignObject,iframe,object,embed,audio,video,metadata,title,desc,style";
  // CSS properties that are also valid SVG attributes
  const PRESENTATION = [
    "fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin",
    "stroke-miterlimit", "stroke-dasharray", "stroke-dashoffset", "stroke-opacity", "opacity", "color",
    "clip-path", "clip-rule", "mask", "filter", "stop-color", "stop-opacity", "flood-color", "flood-opacity",
    "display", "visibility", "overflow", "paint-order", "vector-effect", "font-family", "font-size",
    "font-weight", "font-style", "letter-spacing", "text-anchor", "dominant-baseline",
  ];
  // CSS properties without a matching attribute, kept as an inline style
  const STYLE_ONLY = ["transform", "transform-origin", "transform-box", "mix-blend-mode", "isolation", "mask-type"];

  function parse(text) {
    const source = text.replace(/^\uFEFF/, "");
    const root = parseRoot(source);
    const viewBox = readViewBox(root);
    const license = (source.match(/<!--[\s\S]*?-->/g) || [])
      .map((comment) => comment.replace(/^<!--!?|-->$/g, "").trim())
      .filter((comment) => /licen[cs]e|copyright|©/i.test(comment))
      .join(" ");

    inlineCss(root);
    clean(root);
    normalizePaints(root);

    return { root, viewBox, license, palette: readPalette(root) };
  }

  function parseRoot(source) {
    const xml = new DOMParser().parseFromString(source, "image/svg+xml");
    if (!xml.querySelector("parsererror") && xml.documentElement.localName === "svg") {
      return xml.documentElement;
    }
    // The HTML parser forgives small markup mistakes that strict XML does not
    const html = new DOMParser().parseFromString(source, "text/html").querySelector("svg");
    if (!html) throw new Error("This file is not a valid SVG.");
    return html;
  }

  function readViewBox(root) {
    const parts = (root.getAttribute("viewBox") || "").trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts.every(Number.isFinite) && parts[2] > 0 && parts[3] > 0) {
      return { x: parts[0], y: parts[1], width: parts[2], height: parts[3] };
    }
    const width = parseFloat(root.getAttribute("width"));
    const height = parseFloat(root.getAttribute("height"));
    if (width > 0 && height > 0) return { x: 0, y: 0, width, height };
    return { x: 0, y: 0, width: 24, height: 24 };
  }

  // Resolve <style> blocks and style="" into attributes, in CSS priority order
  function inlineCss(root) {
    const resolved = new Map();
    const collect = (element, style) => {
      if (!resolved.has(element)) resolved.set(element, new Map());
      for (const name of [...PRESENTATION, ...STYLE_ONLY]) {
        const value = style.getPropertyValue(name);
        if (value) resolved.get(element).set(name, value.replace(/url\((["'])(.*?)\1\)/g, "url($2)"));
      }
    };
    const readSheet = (css) => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      return [...sheet.cssRules].filter((rule) => rule.style && rule.selectorText);
    };

    for (const block of root.querySelectorAll("style")) {
      for (const rule of readSheet(block.textContent)) {
        try {
          if (root.matches(rule.selectorText)) collect(root, rule.style);
          root.querySelectorAll(rule.selectorText).forEach((element) => collect(element, rule.style));
        } catch {
          // A selector that cannot match inside a standalone SVG changes nothing
        }
      }
    }
    for (const element of [root, ...root.querySelectorAll("[style]")]) {
      const css = element.getAttribute("style");
      if (css) readSheet(`a{${css}}`).forEach((rule) => collect(element, rule.style));
      element.removeAttribute("style");
    }
    for (const [element, properties] of resolved) {
      const leftover = [];
      for (const [name, value] of properties) {
        if (STYLE_ONLY.includes(name)) leftover.push(`${name}:${value}`);
        else element.setAttribute(name, value);
      }
      if (leftover.length) element.setAttribute("style", leftover.join(";"));
    }
  }

  function clean(root) {
    root.querySelectorAll(UNSAFE).forEach((element) => element.remove());

    const comments = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_COMMENT);
    const stale = [];
    while (comments.nextNode()) stale.push(comments.currentNode);
    stale.forEach((comment) => comment.remove());

    for (const element of [root, ...root.querySelectorAll("*")]) {
      if (element.namespaceURI !== NS) {
        element.remove();
        continue;
      }
      for (const attribute of [...element.attributes]) {
        const { name, localName, namespaceURI, value } = attribute;
        const isLink = localName === "href";
        const unsafeLink = isLink && !/^\s*(#|data:image\/)/i.test(value);
        const foreign = name.includes(":") && !isLink && name !== "xml:space";
        if (unsafeLink || foreign || /^on/i.test(name) || /^(class|data-|aria-|role$|tabindex$)/i.test(name)) {
          element.removeAttributeNode(attribute);
        } else if (isLink && namespaceURI !== XLINK && name.includes(":")) {
          element.removeAttributeNode(attribute);
          element.setAttribute("href", value);
        }
      }
    }
    ["width", "height", "x", "y", "version", "preserveAspectRatio", "overflow", "enable-background", "focusable"]
      .forEach((name) => root.removeAttribute(name));

    // Drop ids nothing points at, so exports are smaller and clash less when pasted into a page
    const used = new Set();
    for (const element of root.querySelectorAll("*")) {
      for (const { localName, value } of element.attributes) {
        for (const match of value.matchAll(/url\(\s*["']?#([^)"']+)["']?\s*\)/g)) used.add(match[1].trim());
        if (localName === "href" && value.trim().startsWith("#")) used.add(value.trim().slice(1));
      }
    }
    for (const element of [root, ...root.querySelectorAll("[id]")]) {
      if (!used.has(element.id)) element.removeAttribute("id");
    }
  }

  let colorContext;
  function parseColor(value) {
    colorContext ??= document.createElement("canvas").getContext("2d");
    colorContext.fillStyle = "#010203";
    colorContext.fillStyle = value;
    const first = colorContext.fillStyle;
    colorContext.fillStyle = "#040506";
    colorContext.fillStyle = value;
    if (first !== colorContext.fillStyle) return null; // not a colour, so the canvas ignored it
    if (first.startsWith("#")) return { hex: first.toUpperCase(), alpha: 1 };
    const [r, g, b, a = 1] = (first.match(/[\d.]+/g) || []).map(Number);
    if (b === undefined) return null;
    const hex = [r, g, b].map((part) => Math.round(part).toString(16).padStart(2, "0")).join("");
    return { hex: `#${hex}`.toUpperCase(), alpha: a };
  }

  function inherited(element, name, fallback) {
    for (let node = element; node && node.nodeType === 1; node = node.parentNode) {
      const value = node.getAttribute(name);
      if (value !== null) return value;
    }
    return fallback;
  }

  // Afterwards every paint is "none", "url(...)" or #RRGGBB
  function normalizePaints(root) {
    const elements = [root, ...root.querySelectorAll("*")];
    const changes = [];
    for (const element of elements) {
      for (const name of PAINTS) {
        const raw = element.getAttribute(name)?.trim();
        if (raw === undefined || /^url\(/i.test(raw)) continue;
        if (/^(none|transparent)$/i.test(raw)) {
          changes.push([element, name, name === "stop-color" ? BLACK : "none", name === "stop-color" ? 0 : 1]);
          continue;
        }
        const value = /^currentcolor$/i.test(raw) ? inherited(element, "color", BLACK) : raw;
        const color = /^currentcolor$/i.test(value) ? { hex: BLACK, alpha: 1 } : parseColor(value);
        changes.push([element, name, color?.hex ?? null, color?.alpha ?? 1]);
      }
    }
    for (const [element, name, value, alpha] of changes) {
      if (value === null) element.removeAttribute(name);
      else element.setAttribute(name, value);
      if (alpha < 1) {
        const opacityName = name === "stop-color" ? "stop-opacity" : `${name}-opacity`;
        const current = parseFloat(element.getAttribute(opacityName) ?? "1");
        element.setAttribute(opacityName, String(round(current * alpha)));
      }
    }
    elements.forEach((element) => element.removeAttribute("color"));

    // Masks use colour as transparency. Pin what they inherit so recolouring cannot break them.
    for (const mask of root.querySelectorAll("mask")) {
      if (!mask.hasAttribute("fill")) mask.setAttribute("fill", inherited(mask, "fill", BLACK));
      if (!mask.hasAttribute("stroke")) mask.setAttribute("stroke", inherited(mask, "stroke", "none"));
    }
    // Shapes with no fill anywhere are black by default. Make that explicit so it can be edited.
    if (!root.hasAttribute("fill")) {
      const usesDefault = [...root.querySelectorAll(SHAPES)].some(
        (shape) => shape.localName !== "line" && isDrawn(shape) && inherited(shape, "fill", null) === null,
      );
      if (usesDefault) root.setAttribute("fill", BLACK);
    }
  }

  function inHiddenPaint(element) {
    return Boolean(element.closest("mask,clipPath,filter"));
  }

  // Shapes in <defs> are templates. They take their colours from the <use> that draws them.
  function isDrawn(shape) {
    return !inHiddenPaint(shape) && !shape.closest("defs,symbol");
  }

  function editablePaints(root) {
    const found = [];
    for (const element of [root, ...root.querySelectorAll("*")]) {
      if (inHiddenPaint(element)) continue;
      for (const name of PAINTS) {
        const value = element.getAttribute(name);
        if (value?.startsWith("#")) found.push([element, name, value]);
      }
    }
    return found;
  }

  function readPalette(root) {
    const counts = new Map();
    for (const [element, name, value] of editablePaints(root)) {
      // A colour set on a container only counts when something visible inherits it
      const isContainer = element === root || element.localName === "g";
      const visible = !isContainer
        || [...element.querySelectorAll(SHAPES)].some((shape) => isDrawn(shape) && painter(shape, name) === element);
      if (visible) counts.set(value, (counts.get(value) || 0) + 1);
    }
    return [...counts].sort((a, b) => b[1] - a[1]).map(([color]) => color);
  }

  function painter(shape, name) {
    for (let node = shape; node && node.nodeType === 1; node = node.parentNode) {
      if (node.hasAttribute(name)) return node;
    }
    return null;
  }

  /**
   * edits: { colors: {from: to}, weight: -10..10, padding: 0..0.4, rotate, flipX, flipY,
   *          background: null | {color, radius: 0..0.5}, size, useCurrentColor, idPrefix }
   */
  function render(model, edits = {}) {
    const root = model.root.cloneNode(true);
    const doc = root.ownerDocument;
    const box = model.viewBox;
    const side = Math.max(box.width, box.height);
    const centerX = box.x + box.width / 2;
    const centerY = box.y + box.height / 2;
    const make = (name, attributes) => {
      const element = doc.createElementNS(NS, name);
      Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, value));
      return element;
    };
    const wrap = (attributes) => {
      const group = make("g", attributes);
      group.append(...root.childNodes);
      root.append(group);
    };

    if (edits.weight) applyWeight(root, edits.weight, side, box, make, wrap);

    const colors = edits.colors || {};
    for (const [element, name, value] of editablePaints(root)) {
      if (edits.useCurrentColor) element.setAttribute(name, "currentColor");
      else if (colors[value]) element.setAttribute(name, colors[value]);
    }

    const { rotate = 0, flipX = false, flipY = false } = edits;
    if (rotate || flipX || flipY) {
      const [x, y] = [round(centerX), round(centerY)];
      wrap({
        transform: `translate(${x} ${y}) rotate(${rotate}) scale(${flipX ? -1 : 1} ${flipY ? -1 : 1}) translate(${-x} ${-y})`,
      });
    }

    const total = side / (1 - 2 * Math.min(edits.padding || 0, 0.45));
    const left = round(centerX - total / 2);
    const top = round(centerY - total / 2);
    if (edits.background) {
      root.prepend(make("rect", {
        x: left, y: top, width: round(total), height: round(total),
        rx: round(total * edits.background.radius), fill: edits.background.color, stroke: "none",
      }));
    }

    if (edits.idPrefix) prefixIds(root, edits.idPrefix);
    root.setAttribute("viewBox", [left, top, round(total), round(total)].join(" "));
    const size = String(edits.size || 24);
    root.setAttribute("width", size);
    root.setAttribute("height", size);

    const text = new XMLSerializer().serializeToString(root).replace(/>\s+</g, "><");
    const notice = model.license ? `<!-- ${model.license.replace(/--+/g, "-")} -->` : "";
    return text.replace(/^(<svg\b[^>]*>)/, `$1${notice}`);
  }

  function applyWeight(root, weight, side, box, make, wrap) {
    const shapes = [...root.querySelectorAll(SHAPES)].filter(isDrawn);
    const strokeOf = (shape) => inherited(shape, "stroke", "none");
    const stroked = shapes.filter((shape) => strokeOf(shape) !== "none");
    const factor = weight > 0 ? 1 + weight * 0.15 : 1 + weight * 0.08;
    const widths = stroked.map((shape) => parseFloat(inherited(shape, "stroke-width", "1")) || 1);
    stroked.forEach((shape, index) => shape.setAttribute("stroke-width", round(widths[index] * factor)));

    if (weight > 0) {
      for (const shape of shapes) {
        // A <use> shows its template, and a fill on the template wins
        const template = shape.localName === "use" && findById(root, linkOf(shape));
        const fill = (template && template.getAttribute("fill")) || inherited(shape, "fill", BLACK);
        if (stroked.includes(shape) || !fill.startsWith("#")) continue;
        shape.setAttribute("stroke", fill);
        shape.setAttribute("stroke-width", round((weight * 0.006 * side) / scaleOf(shape)));
        shape.setAttribute("stroke-linejoin", "round");
      }
    } else if (!stroked.length) {
      // Filled shapes have no line to thin, so trim their edges instead
      const filter = make("filter", {
        id: "thin", x: box.x, y: box.y, width: box.width, height: box.height, filterUnits: "userSpaceOnUse",
      });
      filter.append(
        make("feMorphology", { in: "SourceAlpha", operator: "erode", radius: round(-weight * 0.0014 * side), result: "thin" }),
        make("feComposite", { in: "SourceGraphic", in2: "thin", operator: "in" }),
      );
      wrap({ filter: "url(#thin)" });
      root.prepend(filter);
    }
  }

  function linkOf(element) {
    return (element.getAttribute("href") ?? element.getAttributeNS(XLINK, "href") ?? "").trim().slice(1);
  }

  function findById(root, id) {
    return [...root.querySelectorAll("[id]")].find((element) => element.id === id);
  }

  // Transforms inside the icon would also scale a new stroke, so measure them
  function scaleOf(shape) {
    let scale = 1;
    for (let node = shape; node && node.nodeType === 1; node = node.parentNode) {
      const matrix = node.transform?.baseVal?.consolidate()?.matrix;
      if (matrix) scale *= Math.sqrt(Math.abs(matrix.a * matrix.d - matrix.b * matrix.c)) || 1;
    }
    return scale;
  }

  function prefixIds(root, prefix) {
    const elements = [...root.querySelectorAll("*")];
    if (!elements.some((element) => element.id)) return;
    for (const element of elements) {
      for (const attribute of [...element.attributes]) {
        if (attribute.name === "id") attribute.value = `${prefix}-${attribute.value}`;
        else if (attribute.localName === "href" && attribute.value.trim().startsWith("#")) {
          attribute.value = `#${prefix}-${attribute.value.trim().slice(1)}`;
        } else if (attribute.value.includes("url(")) {
          attribute.value = attribute.value.replace(/url\(\s*["']?#([^)"']+)["']?\s*\)/g, `url(#${prefix}-$1)`);
        }
      }
    }
  }

  function round(value) {
    return Number(value.toFixed(3));
  }

  function toDataUri(svg) {
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
  }

  async function toCanvas(svg, size) {
    const image = new Image();
    image.src = toDataUri(svg);
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    canvas.getContext("2d").drawImage(image, 0, 0, size, size);
    return canvas;
  }

  async function toRaster(svg, size, type) {
    const canvas = await toCanvas(svg, size);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, type, 0.95));
    // Browsers that cannot write WebP silently return a PNG instead
    if (!blob || blob.type !== type) throw new Error(`This browser cannot create ${type.split("/")[1].toUpperCase()} files.`);
    return blob;
  }

  function toReact(svg, componentName) {
    const camel = (name) => name.replace(/[-:]([a-z])/g, (_, letter) => letter.toUpperCase());
    const jsx = svg
      .replace(/<!--([\s\S]*?)-->/g, "")
      .replace(/\sstyle="([^"]*)"/g, (_, css) => {
        const pairs = css.split(";").filter(Boolean).map((pair) => {
          const [name, ...value] = pair.split(":");
          return `${camel(name.trim())}: ${JSON.stringify(value.join(":").trim())}`;
        });
        return ` style={{ ${pairs.join(", ")} }}`;
      })
      .replace(/\s([a-z]+(?:[-:][a-z]+)+)=/g, (_, name) => ` ${camel(name)}=`)
      .replace(/^<svg\b([^>]*)>/, "<svg$1 {...props}>");
    const notice = (svg.match(/<!--([\s\S]*?)-->/) || [])[1];
    const comment = notice ? `/*${notice.replace(/\*\//g, "")}*/\n` : "";
    return `${comment}export function ${componentName}(props) {\n  return (\n    ${jsx}\n  );\n}\n`;
  }

  return { parse, render, toDataUri, toRaster, toReact, parseColor };
})();
