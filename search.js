"use strict";

/* Icon list decoding and search. No page access, so scripts/check.mjs can test it in Node. */
const IconSearch = (() => {
  // Words that mean the same thing. Includes misspellings that exist in the icon names.
  const SYNONYMS = [
    ["trash", "garbage", "delete", "bin", "rubbish", "recycle"],
    ["cart", "basket", "shopping", "checkout"],
    ["gear", "cog", "settings", "preferences", "options"],
    ["user", "person", "profile", "account", "avatar"],
    ["users", "people", "group", "team"],
    ["mail", "email", "envelope", "envelopes", "inbox"],
    ["home", "house"],
    ["search", "magnifier", "magnifying", "find", "loupe"],
    ["edit", "pencil", "pen", "write"],
    ["phone", "telephone", "call", "mobile", "smartphone"],
    ["chat", "message", "comment", "bubble", "conversation"],
    ["picture", "image", "photo", "gallery", "pictures"],
    ["money", "cash", "dollar", "currency", "payment"],
    ["lock", "locked", "padlock", "secure"],
    ["bell", "notification", "alert"],
    ["heart", "love", "like"],
    ["star", "favorite", "favourite", "rating"],
    ["calendar", "calender", "date", "schedule", "event"],
    ["clock", "time", "watch", "hour"],
    ["map", "location", "pin", "marker", "place"],
    ["close", "xmark", "cross", "cancel"],
    ["check", "tick", "checkmark", "done", "success"],
    ["add", "plus", "new", "create"],
    ["minus", "subtract", "remove"],
    ["car", "vehicle", "automobile"],
    ["plane", "airplane", "flight", "aeroplane"],
    ["file", "document", "paper"],
    ["folder", "directory"],
    ["download", "save"],
    ["upload", "import"],
    ["share", "network", "send"],
    ["link", "chain", "url", "hyperlink"],
    ["warning", "caution", "danger", "exclamation"],
    ["help", "question", "support"],
    ["info", "information", "about"],
    ["music", "song", "audio", "note"],
    ["sound", "volume", "speaker"],
    ["video", "movie", "film", "camera"],
    ["wifi", "wi fi", "wireless"],
    ["computer", "desktop", "monitor", "laptop", "pc"],
    ["code", "programming", "developer"],
    ["world", "globe", "earth", "internet"],
    ["sun", "sunny", "light", "brightness"],
    ["moon", "night", "dark"],
    ["rain", "rainy", "weather"],
    ["menu", "hamburger", "bars"],
    ["chart", "graph", "analytics", "statistics"],
    ["gift", "present"],
    ["dog", "puppy"], ["cat", "kitten"],
    ["food", "meal", "eat", "restaurant"],
    ["drink", "beverage", "cup"],
    ["happy", "smile", "smiley", "laugh", "laughing"],
    ["sad", "unhappy", "cry"],
    ["hospital", "medical", "health", "doctor"],
    ["login", "signin", "enter"],
    ["logout", "signout", "exit"],
    ["shield", "security", "protection"],
    ["bag", "handbag", "purse"],
    ["shop", "store", "market"],
    ["landscape", "lanscape", "scenery"],
    ["label", "lable", "tag"],
    ["twitter", "x"],
  ];
  const synonymMap = new Map();
  for (const group of SYNONYMS) {
    for (const word of group) {
      synonymMap.set(word, [...(synonymMap.get(word) || []), ...group.filter((other) => other !== word)]);
    }
  }

  // Library numbers have six digits, so "360-degrees" keeps its 360
  const NUMBER = /^\d{6}-(?=.)/;

  function decodeEntities(value) {
    return value
      .replace(/&#0?39;|&apos;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&amp;/g, "&");
  }

  function normalize(value) {
    return decodeEntities(value).normalize("NFKD").toLowerCase().replace(/[\u0300-\u036f'’]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  }

  function prettyName(name) {
    const words = decodeEntities(name)
      .replace(NUMBER, "")
      .replace(/-?\(\d+\)$/, "")
      .replace(/[-_,\s]+/g, " ")
      .trim();
    return words ? words.charAt(0).toUpperCase() + words.slice(1) : name;
  }

  /*
   * Packed list: "#style" starts a style, "12-Name" is a numbered icon whose number is
   * 12 higher than the one before it ("-Name" means 1 higher), ".name" has no number.
   */
  function encode(byStyle) {
    const lines = [];
    for (const [style, names] of Object.entries(byStyle)) {
      lines.push(`#${style}`);
      let previous = 0;
      for (const name of names) {
        const match = name.match(/^([1-9]\d*)-(.+)$/);
        const step = match ? Number(match[1]) - previous : 0;
        if (match && step >= 0) {
          lines.push(`${step === 1 ? "" : step}-${match[2]}`);
          previous = Number(match[1]);
        } else {
          lines.push(`.${name}`);
        }
      }
    }
    return lines.join("\n");
  }

  function decode(packed) {
    const icons = [];
    let style = "";
    let previous = 0;
    for (const line of packed.split("\n")) {
      if (line[0] === "#") {
        style = line.slice(1);
        previous = 0;
        continue;
      }
      let name;
      if (line[0] === ".") {
        name = line.slice(1);
      } else {
        const dash = line.indexOf("-");
        previous += dash === 0 ? 1 : Number(line.slice(0, dash));
        name = `${previous}${line.slice(dash)}`;
      }
      icons.push({ name, style, key: "" });
    }
    return icons;
  }

  function keyOf(icon) {
    // Built once per icon on the first search, then reused
    if (!icon.key) {
      const name = icon.name.replace(NUMBER, "");
      // Almost every name is plain letters and dashes, which needs no careful cleaning
      const text = /^[a-z0-9]+(-[a-z0-9]+)*$/i.test(name) ? name.toLowerCase().replaceAll("-", " ") : normalize(name);
      icon.key = ` ${text} `;
    }
    return icon.key;
  }

  function prepare(icons, from, to) {
    for (let index = from; index < Math.min(to, icons.length); index += 1) keyOf(icons[index]);
  }

  function matchWord(key, term) {
    if (!key.includes(term.word)) return 0;
    if (key.includes(term.whole)) return 4;
    if (key.includes(term.start)) return 3;
    return term.word.length > 2 ? 1 : 0;
  }

  function variants(word) {
    const list = [];
    if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) list.push(word.slice(0, -1));
    return [...list, ...(synonymMap.get(word) || []), ...list.flatMap((single) => synonymMap.get(single) || [])];
  }

  function makeTerm(word) {
    return {
      word,
      start: ` ${word}`,
      whole: ` ${word} `,
      others: [...new Set(variants(word))].map((other) => ` ${other} `),
      isNumber: /^\d{4,}$/.test(word),
    };
  }

  function scoreIcon(icon, terms) {
    const key = keyOf(icon);
    let total = 0;
    for (const term of terms) {
      let best = matchWord(key, term);
      if (best < 4 && (icon.style === term.word || (term.isNumber && icon.name.startsWith(term.word)))) best = 4;
      if (best < 3 && term.others.some((other) => key.includes(other))) best = 2;
      if (!best) return 0;
      total += best;
    }
    return total;
  }

  // Best matches first: the exact name, then whole words, word starts, synonyms, partial words
  function search(icons, query) {
    const text = normalize(query);
    if (!text) return { items: icons, exact: true };
    const words = [...new Set(text.split(" "))];
    const terms = words.map(makeTerm);
    const whole = ` ${text} `;
    const buckets = [];
    for (const icon of icons) {
      const score = scoreIcon(icon, terms);
      if (!score) continue;
      const bonus = icon.key === whole ? 2 : icon.key.startsWith(whole) ? 1 : 0;
      (buckets[score * 3 + bonus] ??= []).push(icon);
    }
    return {
      items: buckets.reverse().flat(),
      // False when nothing contains the words themselves, only pieces of longer words
      exact: buckets.length > 0 && buckets.length - 1 >= words.length * 2 * 3,
    };
  }

  function distance(a, b, limit) {
    if (Math.abs(a.length - b.length) > limit) return limit + 1;
    let beforePrevious = [];
    let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
    for (let i = 1; i <= a.length; i += 1) {
      const current = [i];
      for (let j = 1; j <= b.length; j += 1) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
          current[j] = Math.min(current[j], beforePrevious[j - 2] + 1);
        }
      }
      beforePrevious = previous;
      previous = current;
    }
    return previous[b.length];
  }

  function buildVocabulary(icons) {
    const counts = new Map();
    for (const icon of icons) {
      for (const word of keyOf(icon).trim().split(" ")) {
        if (word.length > 2 && !/\d/.test(word)) counts.set(word, (counts.get(word) || 0) + 1);
      }
    }
    return counts;
  }

  // "hart" -> "heart". Returns null when every word is already known.
  function suggest(query, vocabulary) {
    let changed = false;
    const words = normalize(query).split(" ").map((word) => {
      if (word.length < 3 || /\d/.test(word) || synonymMap.has(word) || (vocabulary.get(word) || 0) >= 20) return word;
      const limit = word.length > 5 ? 2 : 1;
      let best = null;
      for (const [candidate, count] of vocabulary) {
        if (count < 20 || candidate === word) continue;
        const gap = distance(word, candidate, limit);
        if (gap > limit) continue;
        // Prefer fewer typos, then the same first letter, then the more common word
        const rank = gap * 100 + (candidate[0] === word[0] ? 0 : 50) - Math.log2(count);
        if (!best || rank < best.rank) best = { candidate, rank };
      }
      if (!best) return word;
      changed = true;
      return best.candidate;
    });
    return changed ? words.join(" ") : null;
  }

  return { decode, encode, normalize, prettyName, prepare, search, suggest, buildVocabulary };
})();

if (typeof module !== "undefined") module.exports = IconSearch;
