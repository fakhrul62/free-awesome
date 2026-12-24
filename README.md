# Apiro Free Icon Picker

Search more than 235,000 icons in your browser, restyle them, and download or copy the result.

**Live site:** [free-awesome.vercel.app](https://free-awesome.vercel.app). See the [portfolio project](https://fakhrulalam.site/work/apiro-free-icon-picker/) for an overview.

## What it does

- **Search that forgives.** Word order, plurals, common synonyms ("garbage" finds trash icons) and typos all work.
- **Restyle.** Change every color in an icon, its thickness, padding, rotation and background.
- **Export.** SVG, PNG and WebP files from 64 to 2048 px, or copy SVG code, a React component, a CSS class, a data URI or a PNG image.
- **Save icons** in your browser and download them together as a ZIP, with your current styling applied.
- **Share.** Every icon and search has its own link.
- **Works with a keyboard**, on phones, and in light and dark. Press `?` on the site for shortcuts.

## Run it on your computer

You need [Python 3](https://www.python.org/downloads/). There is nothing to install or build.

On Windows, double-click `start-icon-shelf.bat`. On macOS or Linux:

```bash
python3 serve.py --open
```

The site opens at <http://127.0.0.1:5177>. Use `serve.py` instead of `python -m http.server`, which refuses connections when many icons load at once and leaves blank tiles.

## Change something

After you edit a file or add icons, run these two commands. They need [Node.js](https://nodejs.org) 22 or newer.

```bash
git add freeawesome        # only when you added or changed icons
node scripts/build.mjs     # updates the icon list and file versions
node --test scripts/check.mjs
```

The first build reads every icon and takes up to a minute. Later builds take a few seconds.

GitHub runs the same checks on every push. They catch damaged or scripted icons, an outdated icon list, outdated file versions, and broken search.

## Files

| Path | What it holds |
|---|---|
| `index.html`, `styles.css`, `app.js` | The page |
| `search.js` | Icon list format, search, synonyms and typo suggestions |
| `svg.js` | Cleans, recolors and renders icons for the preview and every export |
| `zip.js` | Writes ZIP files |
| `theme.js` | Applies the saved light or dark theme before the page is drawn |
| `icon-manifest.js` | The icon list, written by `scripts/build.mjs` |
| `freeawesome/` | The SVG icons, one folder per style |
| `scripts/` | Build and checks |
| `vercel.json` | Security headers and caching |

## Icons that are left out

The build leaves an icon off the list when a browser cannot show it, when it contains a script, or when the same drawing with the same name is already in that style. Icons with nothing to see in them are listed by hand in `scripts/left-out.txt`. The files stay in `freeawesome/`. The build prints each damaged icon and the reason.

## Icon licenses

The icons come from many sets, and each set has its own license. Check the license before you use an icon in a product. Exports keep any license text that is in the file.

Do not add Font Awesome Pro icons. Their license does not allow giving them away, and the checks fail when a file carries that license.

## Deployment

Vercel publishes every push to `main`.
