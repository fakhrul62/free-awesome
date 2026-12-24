"use strict";

(() => {
  const $ = (selector) => document.querySelector(selector);
  const PAGE_SIZE = 120;
  const FILE_MODE = window.location.protocol === "file:";
  const REDUCED_MOTION = window.matchMedia("(prefers-reduced-motion: reduce)");
  const SMALL_SCREEN = window.matchMedia("(max-width: 900px)");
  const STYLES = ["all", "line", "solid", "duotone", "bold", "colored", "misc"];
  const IDEAS = ["heart", "arrow", "cat", "coffee", "rocket", "weather", "github", "music", "pizza", "shopping cart", "robot", "calendar"];
  const PRESETS = ["#000000", "#FFFFFF", "#026DEA", "#7C3AED", "#DB2777", "#DC2626", "#F2B705", "#16A34A"];
  const DEFAULT_EDITS = {
    color: null, weight: 0, padding: 0, rotate: 0, flipX: false, flipY: false,
    hasBackground: false, background: "#FFD23F", radius: 22, size: 256,
  };

  const el = {
    total: $("#totalCount"), search: $("#searchInput"), clear: $("#clearSearch"), ideas: $("#ideas"),
    styles: $("#styleFilters"), saved: $("#savedToggle"), savedCount: $("#savedCount"),
    results: $("#resultCount"), hint: $("#searchHint"), tileSize: $("#tileSize"), zip: $("#downloadZip"),
    scroll: $("#iconScroll"), grid: $("#iconGrid"), more: $("#gridEnd"),
    empty: $("#emptyState"), emptyTitle: $("#emptyTitle"), emptyText: $("#emptyText"), emptyAction: $("#emptyAction"),
    editor: $("#editor"), backdrop: $("#backdrop"), closeEditor: $("#closeEditor"),
    stage: $("#previewStage"), preview: $("#previewImage"), message: $("#previewMessage"), sizes: $("#sizeStrip"),
    name: $("#selectedName"), meta: $("#selectedMeta"), save: $("#saveIcon"), share: $("#shareIcon"), license: $("#licenseNote"),
    swatches: $("#swatches"), presets: $("#presets"), colorNote: $("#colorNote"), mix: $("#mixColors"),
    weight: $("#weightRange"), weightOut: $("#weightValue"), padding: $("#paddingRange"), paddingOut: $("#paddingValue"),
    rotate: $("#rotateIcon"), flipX: $("#flipX"), flipY: $("#flipY"), size: $("#exportSize"),
    hasBackground: $("#backgroundToggle"), background: $("#backgroundColor"), radius: $("#radiusRange"), backgroundRow: $("#backgroundRow"),
    reset: $("#resetEdits"), svg: $("#downloadSvg"), png: $("#downloadPng"), webp: $("#downloadWebp"),
    copyFormat: $("#copyFormat"), copy: $("#copyCode"), related: $("#related"), relatedBox: $("#relatedBox"),
    surprise: $("#surprise"), theme: $("#themeToggle"), help: $("#helpButton"), helpDialog: $("#helpDialog"),
    toast: $("#toast"),
  };

  const store = {
    read(key, fallback) {
      try {
        return JSON.parse(localStorage.getItem(`apiro-${key}`)) ?? fallback;
      } catch {
        return fallback;
      }
    },
    write(key, value) {
      try {
        localStorage.setItem(`apiro-${key}`, JSON.stringify(value));
      } catch {
        // Private browsing or full storage: the page still works, it just forgets
      }
    },
  };

  const savedList = store.read("saved", []);
  const state = {
    icons: [], byPath: new Map(), query: "", style: "all", showSaved: false,
    items: [], shown: 0, selected: null, isChosen: false, model: null, request: 0,
    colors: {}, edits: { ...DEFAULT_EDITS },
    saved: new Set(Array.isArray(savedList) ? savedList : []),
    vocabulary: null,
  };

  const idOf = (icon) => `${icon.style}/${icon.name}`;
  // The version changes when any icon does, so browsers never keep showing an outdated drawing
  const iconVersion = $("#iconData").dataset.icons;
  const urlOf = (icon) => `freeawesome/${icon.style}/${encodeURIComponent(icon.name)}.svg?v=${iconVersion}`;
  const titleOf = (icon) => IconSearch.prettyName(icon.name);
  const capital = (word) => word.charAt(0).toUpperCase() + word.slice(1);
  const count = (number, word) => `${number.toLocaleString()} ${word}${number === 1 ? "" : "s"}`;

  /* ---------- Loading the icon list ---------- */

  function loadList() {
    el.grid.replaceChildren(...Array.from({ length: 48 }, () => {
      const ghost = document.createElement("div");
      ghost.className = "tile is-ghost";
      return ghost;
    }));
    el.empty.hidden = true;
    if (window.ICON_DATA) return start();

    const script = document.createElement("script");
    script.src = $("#iconData").href;
    script.onload = start;
    script.onerror = () => {
      script.remove();
      el.grid.replaceChildren();
      showEmpty("The icon list did not load", "Check your connection, then try again.", "Try again", loadList);
    };
    document.head.append(script);
    return undefined;
  }

  function start() {
    state.icons = IconSearch.decode(window.ICON_DATA);
    window.ICON_DATA = null;
    state.byPath = new Map(state.icons.map((icon) => [idOf(icon), icon]));
    state.saved = new Set([...state.saved].filter((id) => state.byPath.has(id)));
    el.total.textContent = count(state.icons.length, "icon");

    const params = new URLSearchParams(window.location.search);
    state.query = params.get("q") || "";
    state.style = STYLES.includes(params.get("style")) ? params.get("style") : "all";
    el.search.value = state.query;
    if (document.activeElement === document.body && !SMALL_SCREEN.matches) el.search.focus({ preventScroll: true });

    renderStyles();
    renderSavedCount();
    applyFilters();
    const linked = state.byPath.get(params.get("icon"));
    // Greet each visit with a different icon from the first screen
    const first = linked || state.items[Math.floor(Math.random() * Math.min(24, state.items.length))];
    if (first) select(first, { isChosen: Boolean(linked) });
    prepareSearch(0);
  }

  // Get search ready in small steps, so the first keystroke is quick and the page never freezes
  function prepareSearch(from) {
    if (from >= state.icons.length) return;
    IconSearch.prepare(state.icons, from, from + 8000);
    window.setTimeout(prepareSearch, 16, from + 8000);
  }

  /* ---------- Search and grid ---------- */

  function applyFilters() {
    let pool = state.icons;
    if (state.showSaved) pool = [...state.saved].reverse().map((id) => state.byPath.get(id));
    if (state.style !== "all") pool = pool.filter((icon) => icon.style === state.style);

    const { items, exact } = IconSearch.search(pool, state.query);
    state.items = items;
    state.shown = 0;
    el.grid.replaceChildren();
    el.scroll.scrollTop = 0;
    el.clear.hidden = !state.query;
    el.zip.hidden = !state.showSaved || !items.length;
    el.results.textContent = `${count(items.length, "icon")}${state.showSaved ? " saved" : ""}`;
    el.empty.hidden = true;
    showSuggestion(exact);
    if (items.length) showMore();
    else if (state.showSaved && !state.saved.size) {
      showEmpty("Nothing saved yet", "Press the star on any icon to keep it here.", "Browse all icons", () => setSaved(false));
    } else {
      showEmpty(`No icons for "${state.query || capital(state.style)}"`, "Try a shorter or simpler word.", "Clear search and filters", clearAll);
    }
    syncUrl();
  }

  function showSuggestion(exact) {
    el.hint.replaceChildren();
    if (!state.query || exact || state.showSaved) return;
    state.vocabulary ??= IconSearch.buildVocabulary(state.icons);
    const better = IconSearch.suggest(state.query, state.vocabulary);
    if (!better) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "link-button";
    button.textContent = better;
    button.addEventListener("click", () => setQuery(better));
    el.hint.append("Did you mean ", button, "?");
  }

  function showEmpty(title, text, action, onClick) {
    el.empty.hidden = false;
    el.emptyTitle.textContent = title;
    el.emptyText.textContent = text;
    el.emptyAction.textContent = action;
    el.emptyAction.onclick = onClick;
  }

  function makeTile(icon) {
    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = "tile";
    tile.dataset.id = idOf(icon);
    tile.tabIndex = -1;
    tile.title = `${titleOf(icon)} (${capital(icon.style)})`;
    tile.classList.toggle("is-active", icon === state.selected);
    tile.classList.toggle("is-saved", state.saved.has(idOf(icon)));

    const image = document.createElement("img");
    image.src = urlOf(icon);
    image.alt = "";
    image.className = "is-loading";
    image.addEventListener("load", () => image.classList.remove("is-loading"), { once: true });
    image.loading = "lazy";
    image.decoding = "async";
    image.width = 40;
    image.height = 40;
    const label = document.createElement("span");
    label.textContent = titleOf(icon);
    tile.append(image, label);
    return tile;
  }

  function showMore() {
    if (state.shown >= state.items.length) return;
    const next = state.items.slice(state.shown, state.shown + PAGE_SIZE);
    const isFirst = state.shown === 0;
    el.grid.append(...next.map(makeTile));
    state.shown += next.length;
    if (isFirst) el.grid.firstElementChild.tabIndex = 0;
  }

  function setQuery(value) {
    el.search.value = value;
    state.query = value;
    applyFilters();
  }

  function clearAll() {
    state.style = "all";
    state.showSaved = false;
    el.saved.setAttribute("aria-pressed", "false");
    renderStyles();
    setQuery("");
    el.search.focus();
  }

  function setSaved(isOn) {
    state.showSaved = isOn;
    el.saved.setAttribute("aria-pressed", String(isOn));
    applyFilters();
  }

  function renderStyles() {
    el.styles.replaceChildren(...STYLES.map((style) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "chip";
      button.textContent = capital(style);
      button.setAttribute("aria-pressed", String(style === state.style));
      button.addEventListener("click", () => {
        state.style = style;
        [...el.styles.children].forEach((other) => other.setAttribute("aria-pressed", String(other === button)));
        applyFilters();
      });
      return button;
    }));
  }

  function moveInGrid(event) {
    const tiles = [...el.grid.children];
    const index = tiles.indexOf(document.activeElement);
    if (index < 0) return;
    const columns = getComputedStyle(el.grid).gridTemplateColumns.split(" ").length;
    const steps = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns, Home: -index, End: tiles.length - 1 - index };
    const step = steps[event.key];
    if (step === undefined) return;
    event.preventDefault();
    if (event.key === "ArrowUp" && index < columns) {
      el.search.focus();
      return;
    }
    if (index + step >= tiles.length) showMore();
    const target = el.grid.children[Math.min(index + step, el.grid.children.length - 1)];
    focusTile(target);
  }

  function focusTile(tile) {
    if (!tile) return;
    el.grid.querySelector('[tabindex="0"]')?.setAttribute("tabindex", "-1");
    tile.tabIndex = 0;
    tile.focus();
  }

  /* ---------- Editor ---------- */

  async function select(icon, { isChosen = true } = {}) {
    const request = ++state.request;
    state.selected = icon;
    state.isChosen = isChosen;
    state.model = null;
    state.colors = {};
    el.name.textContent = titleOf(icon);
    el.meta.textContent = `${capital(icon.style)} style`;
    el.license.hidden = true;
    el.message.hidden = true;
    el.grid.querySelector(".is-active")?.classList.remove("is-active");
    el.grid.querySelector(`[data-id="${CSS.escape(idOf(icon))}"]`)?.classList.add("is-active");
    renderSaveButton();
    setReady(false);
    if (isChosen) openEditor();
    syncUrl();
    window.setTimeout(() => request === state.request && renderRelated(icon), 60);

    if (FILE_MODE) {
      el.preview.src = urlOf(icon);
      showMessage("Preview only. Open start-icon-shelf.bat to edit and download icons.");
      return;
    }
    try {
      const response = await fetch(urlOf(icon));
      if (!response.ok) throw new Error(`The server answered ${response.status}.`);
      const model = SvgEngine.parse(await response.text());
      if (request !== state.request) return;
      state.model = model;
      el.license.hidden = !/commercial license/i.test(model.license);
      renderSwatches();
      setReady(true);
      refresh();
      if (!REDUCED_MOTION.matches) {
        el.preview.animate([{ transform: "scale(.8)" }, { transform: "scale(1.05)" }, { transform: "scale(1)" }], { duration: 220, easing: "ease-out" });
      }
    } catch (error) {
      if (request !== state.request) return;
      console.error(error);
      el.preview.removeAttribute("src");
      showMessage("This icon did not load. Check your connection and select it again.");
    }
  }

  function showMessage(text) {
    el.message.textContent = text;
    el.message.hidden = false;
  }

  function setReady(isReady) {
    [el.svg, el.png, el.webp, el.copy, el.mix].forEach((button) => {
      button.disabled = !isReady;
    });
  }

  // Colours for one icon: a single-colour icon follows the chosen colour, others map each colour
  function colorsFor(model, colors) {
    if (model.palette.length !== 1) return colors;
    return state.edits.color ? { [model.palette[0]]: state.edits.color } : {};
  }

  function renderIcon(model, icon, extra = {}) {
    const { edits } = state;
    return SvgEngine.render(model, {
      ...edits,
      colors: colorsFor(model, extra.colors ?? state.colors),
      padding: edits.padding / 100,
      background: edits.hasBackground ? { color: edits.background, radius: edits.radius / 100 } : null,
      idPrefix: `i${icon.name.match(/^\d{6}/)?.[0] ?? IconSearch.normalize(icon.name).replace(/ /g, "-")}`,
      ...extra.edits,
    });
  }

  function refresh() {
    const { edits } = state;
    el.weightOut.textContent = edits.weight > 0 ? `+${edits.weight}` : String(edits.weight);
    el.paddingOut.textContent = `${edits.padding}%`;
    el.weight.value = edits.weight;
    el.padding.value = edits.padding;
    el.size.value = edits.size;
    el.background.value = edits.background.toLowerCase();
    el.radius.value = edits.radius;
    el.hasBackground.checked = edits.hasBackground;
    el.backgroundRow.hidden = !edits.hasBackground;
    el.flipX.setAttribute("aria-pressed", String(edits.flipX));
    el.flipY.setAttribute("aria-pressed", String(edits.flipY));
    const isEdited = Object.keys(state.colors).length > 0
      || Object.keys(DEFAULT_EDITS).some((key) => key !== "size" && edits[key] !== DEFAULT_EDITS[key]);
    el.reset.hidden = !isEdited;
    if (!state.model) return;

    const svg = renderIcon(state.model, state.selected);
    const uri = SvgEngine.toDataUri(svg);
    el.preview.src = uri;
    el.preview.alt = titleOf(state.selected);
    [...el.sizes.querySelectorAll("img")].forEach((image) => {
      image.src = uri;
    });
  }

  function makeSwatch(value, label, onInput) {
    const input = document.createElement("input");
    input.type = "color";
    input.className = "swatch";
    input.value = value.toLowerCase();
    input.title = label;
    input.setAttribute("aria-label", label);
    input.addEventListener("input", () => onInput(input.value.toUpperCase()));
    return input;
  }

  function renderSwatches() {
    const { palette } = state.model;
    const isSingle = palette.length === 1;
    const LIMIT = 24;
    el.presets.hidden = !isSingle;
    el.mix.hidden = !palette.length;
    el.colorNote.textContent = palette.length === 0
      ? "This icon has no plain colors to change."
      : palette.length > LIMIT ? `Showing the ${LIMIT} most used of ${palette.length} colors.` : "";

    if (isSingle) {
      const input = makeSwatch(state.edits.color || palette[0], "Icon color", (value) => {
        state.edits.color = value;
        renderPresets();
        refresh();
      });
      el.swatches.replaceChildren(input);
      renderPresets();
    } else {
      el.swatches.replaceChildren(...palette.slice(0, LIMIT).map((original, index) => makeSwatch(
        state.colors[original] || original,
        `Color ${index + 1}, originally ${original}`,
        (value) => {
          state.colors[original] = value;
          refresh();
        },
      )));
    }
  }

  function renderPresets() {
    const current = state.edits.color || state.model?.palette[0];
    el.presets.replaceChildren(...PRESETS.map((color) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "preset";
      button.style.setProperty("--swatch", color);
      button.title = color;
      button.setAttribute("aria-label", `Use color ${color}`);
      button.setAttribute("aria-pressed", String(color === current));
      button.addEventListener("click", () => {
        state.edits.color = color;
        renderSwatches();
        refresh();
        el.presets.querySelector('[aria-pressed="true"]')?.focus();
      });
      return button;
    }));
  }

  // Turns every colour by the same random amount, so shades stay in step with each other
  function mixColors() {
    if (!state.model) return;
    const turn = 40 + Math.random() * 280;
    const spin = (hex) => {
      const [r, g, b] = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255);
      const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)];
      const light = (max + min) / 2;
      const range = max - min;
      if (range < 0.06) return hex;
      const saturation = range / (1 - Math.abs(2 * light - 1));
      const sector = max === r ? ((g - b) / range + 6) % 6 : max === g ? (b - r) / range + 2 : (r - g) / range + 4;
      return SvgEngine.parseColor(`hsl(${(sector * 60 + turn) % 360} ${saturation * 100}% ${light * 100}%)`).hex;
    };
    if (state.model.palette.length === 1) {
      state.edits.color = SvgEngine.parseColor(`hsl(${Math.random() * 360} 80% 45%)`).hex;
    } else {
      state.model.palette.forEach((original) => {
        state.colors[original] = spin(state.colors[original] || original);
      });
    }
    renderSwatches();
    refresh();
  }

  function resetEdits() {
    state.edits = { ...DEFAULT_EDITS, size: state.edits.size };
    state.colors = {};
    if (state.model) renderSwatches();
    refresh();
  }

  function renderRelated(icon) {
    const words = IconSearch.normalize(titleOf(icon)).split(" ").filter((word) => word.length > 2 && !/^\d+$/.test(word));
    const matches = words.length ? IconSearch.search(state.icons, words.slice(0, 2).join(" ")).items : [];
    const others = matches.filter((other) => other !== icon).slice(0, 12);
    el.relatedBox.hidden = !others.length;
    el.related.replaceChildren(...others.map((other) => {
      const tile = makeTile(other);
      tile.tabIndex = 0;
      tile.setAttribute("aria-label", tile.title);
      return tile;
    }));
  }

  // On small screens the editor is a sheet that slides over the grid
  function openEditor() {
    if (!SMALL_SCREEN.matches || el.editor.classList.contains("is-open")) return;
    el.editor.classList.add("is-open");
    el.backdrop.hidden = false;
    setPageInert(true);
    el.closeEditor.focus({ preventScroll: true });
  }

  function setPageInert(isInert) {
    $("#browser").inert = isInert;
    $("#topbar").inert = isInert;
  }

  function closeEditor() {
    if (!el.editor.classList.contains("is-open")) return;
    el.editor.classList.remove("is-open");
    el.backdrop.hidden = true;
    setPageInert(false);
    const tile = state.selected && el.grid.querySelector(`[data-id="${CSS.escape(idOf(state.selected))}"]`);
    if (tile) focusTile(tile);
  }

  /* ---------- Saved icons ---------- */

  function toggleSaved() {
    if (!state.selected) return;
    const id = idOf(state.selected);
    const isSaved = !state.saved.has(id);
    if (isSaved) state.saved.add(id);
    else state.saved.delete(id);
    store.write("saved", [...state.saved]);
    document.querySelectorAll(`.tile[data-id="${CSS.escape(id)}"]`).forEach((tile) => tile.classList.toggle("is-saved", isSaved));
    renderSaveButton();
    renderSavedCount();
    if (state.showSaved) applyFilters();
    toast(isSaved ? "Saved" : "Removed from saved");
    if (isSaved) burst(el.save);
  }

  function renderSaveButton() {
    const isSaved = Boolean(state.selected) && state.saved.has(idOf(state.selected));
    el.save.setAttribute("aria-pressed", String(isSaved));
    el.save.title = isSaved ? "Remove from saved (S)" : "Save this icon (S)";
  }

  function renderSavedCount() {
    el.savedCount.textContent = state.saved.size.toLocaleString();
  }

  async function downloadZip() {
    const queue = [...state.items];
    const total = queue.length;
    const files = [];
    const names = new Set();
    let failed = 0;
    el.zip.disabled = true;
    const work = async () => {
      while (queue.length) {
        const icon = queue.shift();
        try {
          const response = await fetch(urlOf(icon));
          if (!response.ok) throw new Error(`The server answered ${response.status}.`);
          const text = renderIcon(SvgEngine.parse(await response.text()), icon, { colors: {} });
          let name = fileName(icon, "svg");
          for (let copy = 2; names.has(name); copy += 1) name = fileName(icon, "svg", `-${copy}`);
          names.add(name);
          files.push({ name, text });
        } catch (error) {
          failed += 1;
          console.error(idOf(icon), error);
        }
        el.zip.textContent = `Packing ${files.length + failed} of ${total}`;
      }
    };
    await Promise.all(Array.from({ length: 6 }, work));
    el.zip.textContent = "Download ZIP";
    el.zip.disabled = false;
    if (!files.length) {
      toast("The icons did not load. Check your connection and try again.");
      return;
    }
    saveFile(new Blob([makeZip(files)], { type: "application/zip" }), "apiro-icons.zip");
    toast(failed ? `${count(files.length, "icon")} downloaded, ${failed} did not load` : `${count(files.length, "icon")} downloaded`);
  }

  /* ---------- Export ---------- */

  function fileName(icon, extension, suffix = "") {
    const slug = IconSearch.normalize(titleOf(icon)).replace(/ /g, "-").slice(0, 60) || icon.name;
    return `${slug}-${icon.style}${suffix}.${extension}`;
  }

  function saveFile(blob, name) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }

  async function download(type, button) {
    if (!state.model) return;
    const icon = state.selected;
    const svg = renderIcon(state.model, icon);
    try {
      const blob = type === "svg"
        ? new Blob([svg], { type: "image/svg+xml" })
        : await SvgEngine.toRaster(svg, state.edits.size, `image/${type}`);
      saveFile(blob, fileName(icon, type));
      toast(`${type.toUpperCase()} downloaded`);
      burst(button);
    } catch (error) {
      console.error(error);
      toast(error.message.startsWith("This browser") ? error.message : `The ${type.toUpperCase()} could not be created. Try the SVG instead.`);
    }
  }

  function codeFor(format) {
    const icon = state.selected;
    const isPlain = state.model.palette.length === 1 && !state.edits.color;
    const words = IconSearch.normalize(titleOf(icon)).split(" ").filter(Boolean);
    // Code follows the text colour of the page unless a colour was picked
    const svg = (size) => renderIcon(state.model, icon, { edits: { useCurrentColor: isPlain, size } });
    if (format === "svg") return svg(24);
    if (format === "react") {
      const component = words.map(capital).join("").replace(/^(?=\d)/, "Icon");
      return SvgEngine.toReact(svg(24), component.slice(0, 50) || "Icon");
    }
    const uri = SvgEngine.toDataUri(renderIcon(state.model, icon));
    if (format === "uri") return uri;
    const { size } = state.edits;
    const quoted = `url("${uri.replace(/'/g, "%27")}")`;
    const paint = isPlain
      ? `  background: currentColor;\n  mask: ${quoted} center / contain no-repeat;\n`
      : `  background: ${quoted} center / contain no-repeat;\n`;
    return `.icon-${words.join("-").slice(0, 50) || "custom"} {\n  display: inline-block;\n  width: ${size}px;\n  height: ${size}px;\n${paint}}\n`;
  }

  async function copy() {
    if (!state.model) return;
    const format = el.copyFormat.value;
    try {
      if (format === "png") {
        // Safari only allows this when the clipboard receives the unfinished image straight away
        const png = SvgEngine.toRaster(renderIcon(state.model, state.selected), state.edits.size, "image/png");
        await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
      } else {
        await copyText(codeFor(format));
      }
      toast(`${el.copyFormat.selectedOptions[0].textContent} copied`);
      burst(el.copy);
    } catch (error) {
      console.error(error);
      toast(format === "png" ? "This browser cannot copy images. Download the PNG instead." : "The browser blocked copying. Download the SVG instead.");
    }
  }

  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return;
    }
    const area = document.createElement("textarea");
    area.value = text;
    area.className = "offscreen";
    document.body.append(area);
    area.select();
    const isCopied = document.execCommand("copy");
    area.remove();
    if (!isCopied) throw new Error("Copying was blocked");
  }

  async function shareLink() {
    const url = `${window.location.origin}${window.location.pathname}?icon=${encodeURIComponent(idOf(state.selected)).replace(/%2F/g, "/")}`;
    try {
      if (navigator.share && SMALL_SCREEN.matches) await navigator.share({ title: `${titleOf(state.selected)} icon`, url });
      else {
        await copyText(url);
        toast("Link copied");
      }
    } catch (error) {
      if (error.name !== "AbortError") toast("The browser blocked copying the link.");
    }
  }

  function syncUrl() {
    if (FILE_MODE) return;
    const params = new URLSearchParams();
    if (state.query) params.set("q", state.query);
    if (state.style !== "all") params.set("style", state.style);
    if (state.isChosen) params.set("icon", idOf(state.selected));
    const text = params.toString().replace(/%2F/g, "/");
    window.clearTimeout(syncUrl.timer);
    // Browsers limit how often the address may change, so wait for typing to settle
    syncUrl.timer = window.setTimeout(() => {
      window.history.replaceState(null, "", text ? `?${text}` : window.location.pathname);
      document.title = state.query ? `${state.query} icons | Apiro Free Icon Picker` : "Apiro Free Icon Picker";
    }, 250);
  }

  /* ---------- Fun ---------- */

  function surprise() {
    const pool = state.items.length ? state.items : state.icons;
    if (!pool.length) return;
    select(pool[Math.floor(Math.random() * pool.length)]);
    if (REDUCED_MOTION.matches) return;
    el.surprise.querySelector("svg").animate(
      [{ transform: "rotate(0) scale(1)" }, { transform: "rotate(200deg) scale(1.3)" }, { transform: "rotate(360deg) scale(1)" }],
      { duration: 450, easing: "ease-out" },
    );
  }

  // Little copies of the icon fly out of the button that was pressed
  function burst(origin) {
    if (REDUCED_MOTION.matches || !el.preview.src) return;
    const box = origin.getBoundingClientRect();
    for (let index = 0; index < 9; index += 1) {
      const bit = document.createElement("img");
      bit.src = el.preview.src;
      bit.alt = "";
      bit.className = "confetti";
      bit.style.left = `${box.left + box.width / 2 - 11}px`;
      bit.style.top = `${box.top + box.height / 2 - 11}px`;
      document.body.append(bit);
      const angle = (Math.PI * (index + 0.5)) / 9;
      const reach = 70 + Math.random() * 70;
      const x = Math.cos(angle) * reach;
      const y = -Math.sin(angle) * reach;
      bit.animate([
        { transform: "translate(0, 0) scale(.4)", opacity: 1 },
        { transform: `translate(${x}px, ${y}px) rotate(${x * 2}deg) scale(1)`, opacity: 1, offset: 0.55 },
        { transform: `translate(${x * 1.2}px, ${y + 90}px) rotate(${x * 4}deg) scale(.7)`, opacity: 0 },
      ], { duration: 800, easing: "cubic-bezier(.2,.7,.4,1)" }).finished.finally(() => bit.remove());
    }
  }

  function toast(message) {
    el.toast.textContent = message;
    el.toast.classList.add("is-visible");
    window.clearTimeout(toast.timer);
    toast.timer = window.setTimeout(() => el.toast.classList.remove("is-visible"), 2600);
  }

  function toggleTheme() {
    const systemIsDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const current = document.documentElement.dataset.theme || (systemIsDark ? "dark" : "light");
    const next = current === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    store.write("theme", next);
  }

  /* ---------- Events ---------- */

  function bind() {
    let typing;
    el.search.addEventListener("input", () => {
      window.clearTimeout(typing);
      typing = window.setTimeout(() => {
        state.query = el.search.value.trim();
        applyFilters();
      }, 90);
    });
    el.search.addEventListener("keydown", (event) => {
      if (event.key === "ArrowDown" || event.key === "Enter") {
        const first = el.grid.querySelector("button.tile");
        if (!first) return;
        event.preventDefault();
        focusTile(first);
      } else if (event.key === "Escape" && el.search.value) {
        event.stopPropagation();
        setQuery("");
      }
    });
    el.clear.addEventListener("click", () => {
      setQuery("");
      el.search.focus();
    });
    el.ideas.append(...IDEAS.map((idea) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "link-button";
      button.textContent = idea;
      button.addEventListener("click", () => setQuery(idea));
      return button;
    }));

    el.saved.addEventListener("click", () => setSaved(!state.showSaved));
    el.zip.addEventListener("click", downloadZip);
    const openTile = (event) => {
      const tile = event.target.closest("button.tile");
      const icon = tile && state.byPath.get(tile.dataset.id);
      if (!icon) return;
      if (tile.parentElement === el.grid) focusTile(tile);
      select(icon);
    };
    el.grid.addEventListener("click", openTile);
    el.related.addEventListener("click", openTile);
    el.grid.addEventListener("keydown", moveInGrid);
    // One quiet retry for icons that fail on a shaky connection
    el.scroll.addEventListener("error", ({ target }) => {
      if (target.tagName !== "IMG" || target.dataset.retried) {
        target.closest?.(".tile")?.classList.add("is-broken");
        return;
      }
      target.dataset.retried = "yes";
      window.setTimeout(() => {
        target.loading = "eager";
        target.src = `${target.src}?retry`;
      }, 800);
    }, true);
    new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && showMore(), {
      root: el.scroll, rootMargin: "600px",
    }).observe(el.more);

    el.tileSize.value = store.read("tile-size", 92);
    const applyTileSize = () => el.grid.style.setProperty("--tile", `${el.tileSize.value}px`);
    applyTileSize();
    el.tileSize.addEventListener("input", applyTileSize);
    el.tileSize.addEventListener("change", () => store.write("tile-size", Number(el.tileSize.value)));

    const edit = (element, key, read) => element.addEventListener("input", () => {
      state.edits[key] = read(element);
      refresh();
    });
    edit(el.weight, "weight", (input) => Number(input.value));
    edit(el.padding, "padding", (input) => Number(input.value));
    edit(el.size, "size", (input) => Number(input.value));
    edit(el.radius, "radius", (input) => Number(input.value));
    edit(el.background, "background", (input) => input.value.toUpperCase());
    edit(el.hasBackground, "hasBackground", (input) => input.checked);
    el.rotate.addEventListener("click", () => {
      state.edits.rotate = (state.edits.rotate + 90) % 360;
      refresh();
    });
    [["flipX", el.flipX], ["flipY", el.flipY]].forEach(([key, button]) => button.addEventListener("click", () => {
      state.edits[key] = !state.edits[key];
      refresh();
    }));
    el.mix.addEventListener("click", mixColors);
    el.reset.addEventListener("click", resetEdits);
    document.querySelectorAll('input[name="stage"]').forEach((input) => input.addEventListener("change", () => {
      el.stage.dataset.stage = input.value;
    }));

    el.svg.addEventListener("click", () => download("svg", el.svg));
    el.png.addEventListener("click", () => download("png", el.png));
    el.webp.addEventListener("click", () => download("webp", el.webp));
    el.copy.addEventListener("click", copy);
    el.copyFormat.value = store.read("copy-format", "svg");
    if (!el.copyFormat.value) el.copyFormat.value = "svg";
    el.copyFormat.addEventListener("change", () => store.write("copy-format", el.copyFormat.value));
    el.save.addEventListener("click", toggleSaved);
    el.share.addEventListener("click", shareLink);

    el.surprise.addEventListener("click", surprise);
    el.theme.addEventListener("click", toggleTheme);
    el.help.addEventListener("click", () => el.helpDialog.showModal());
    el.helpDialog.addEventListener("click", (event) => {
      if (event.target === el.helpDialog) el.helpDialog.close();
    });
    el.closeEditor.addEventListener("click", closeEditor);
    el.backdrop.addEventListener("click", closeEditor);
    SMALL_SCREEN.addEventListener("change", closeEditor);

    document.addEventListener("keydown", onShortcut);
  }

  function onShortcut(event) {
    if (event.key === "Escape") {
      closeEditor();
      return;
    }
    const isTyping = event.target.matches("input:not([type=range], [type=color], [type=checkbox], [type=radio]), select, textarea");
    if (isTyping || event.ctrlKey || event.metaKey || event.altKey || el.helpDialog.open) return;
    const actions = {
      "/": () => {
        closeEditor();
        el.search.focus();
        el.search.select();
      },
      "?": () => el.helpDialog.showModal(),
      r: surprise, s: toggleSaved, c: copy, m: mixColors, t: toggleTheme,
      d: () => download("svg", el.svg),
    };
    const action = actions[event.key.length === 1 ? event.key.toLowerCase() : event.key];
    if (!action) return;
    event.preventDefault();
    action();
  }

  bind();
  refresh();
  loadList();
})();
