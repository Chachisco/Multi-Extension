# PDF Viewer & Better Web Search

A Chrome/Edge extension combining an academic-focused PDF viewer & annotator (built on `pdf.js` and `pdf-lib`) with a multi-track web & PDF search engine.

![PDF Viewer Overview with Sidebar, Horizontally Panned Page, Sticky Note, and Reference Preview](docs/screenshots/overview-reference-preview.png)

---

## 📸 Feature Highlights

| LaTeX Palette, Sticky Notes & Inline Formulas | Custom Extraction Settings (Per-Document & Global) |
| :---: | :---: |
| ![LaTeX Symbols Palette and Rich Sticky Notes](docs/screenshots/latex-palette-notes.png) | ![Custom Regex and Template Extraction Settings](docs/screenshots/extraction-settings.png) |

| Multi-Track Color Search (PDF & Web) |
| :---: |
| ![Multi-Track Search with Simultaneous Color Highlights](docs/screenshots/multi-track-search.png) |

---

## ✨ Core Features

### 📄 PDF Viewer

A custom PDF reader and annotator built on top of `pdf.js` and `pdf-lib`.

* **Header UI Modes:**
  * `Fixed Mode`: The toolbar remains permanently visible.
  * `Ghost Mode`: The top bar becomes transparent when idle, keeping the page counter visible.
  * `Minimal Mode`: Hides the entire toolbar when idle.
* **Modular Resizable Sidebar:**
  * Clean dropdown navigation header + **Home Hub** with document stats and quick access to **Outline**, **Thumbnails**, **Figures & Tables**, **Bibliography**, **Bookmarks**, **LaTeX Symbols**, and **Settings**.
  * Resizable width and dockable to either the left or right side of the viewport.
* **Page Management:**
  * **Reorder:** Drag and drop pages in the Thumbnail sidebar to rearrange them.
  * **Edit:** Rotate (90º increments) or delete individual pages.
  * **Merge:** Insert external PDFs into the current document at a specific page index (or append to the end).
* **Automatic Extraction & Customizable Patterns:**
  * **Figures, Tables & Equations:** Automatically extracts document elements and groups them by detected captions vs. in-text mentions, with built-in search and filtering.
  * **Bibliography:** Detects references with configurable page ranges and Crossref metadata lookup.
  * **Per-Document & Global Settings:** Override default extraction patterns using intuitive templates (e.g. `Figs. %n -`, `Tabela %n:`) or full Regular Expressions with case-sensitivity toggles (`Aa`) and live regex preview.
* **LaTeX Symbols & Text Formatting Palette:**
  * Dedicated sidebar tab with accent-insensitive search across **Text Formatting** actions (bold, italic, underline, highlight, inline code, sub/superscripts, checklists) and **100+ LaTeX/Math symbols** (Greek letters, calculus, operators, relations, arrows, sets, and logic).
  * Automatically inserts at the cursor position (wrapping selections or placing the cursor inside delimiters like `**|**`) in both Sticky Notes and Free Text Boxes; clicking a symbol with no active editor copies it to the clipboard.
  * Configurable in **Settings**: switch between **Spacious** and **Compact** grids, and between inserting Unicode symbols (`α`) or LaTeX commands (`\alpha`) — `Shift + Click` inverts the insert mode on the fly.
* **Reference Preview & Split-Screen:**
  * **Picture-in-Picture:** `Shift + Click` on any internal link, sidebar figure, bibliography item, or outline entry to open a floating, resizable preview window without losing your reading position (supports editable page input and independent `Ctrl + Scroll` zoom).
  * **Split-Screen:** Dock the preview window for a 50/50 side-by-side reading layout.
  * **Horizontal Panning:** Use the bottom horizontal slider to shift the PDF page left or right—ideal for keeping text unobstructed alongside floating previews or notes.
  * **Smart Highlighting:** Briefly flashes a yellow highlight over the exact target coordinate when jumping or previewing.
* **Focus Mode:** A mouse-tracking reading ruler with two visual modes (`Lantern` and `Line`) and adjustable window height.
* **Annotation, Selection Toolbar & Drawing Tools:**
  * **Floating Selection Toolbar:** Selecting text reveals quick actions to highlight, underline, or bookmark with custom colors and sizes.
  * **Freehand Drawing & Universal Eraser:** Draw directly on pages and erase highlights, underlines, or strokes.
  * **Free Text Boxes:** Type directly onto the PDF with custom color, size, alignment, **inline Markdown & LaTeX formatting**, or toggle into interactive **PDF Form Widgets**.
  * **History:** Undo (`Ctrl + Z`) and Redo (`Ctrl + Y` / `Ctrl + Shift + Z`) for annotations and drawings.
* **Interactive Sticky Notes & Bookmarks:**
  * **Markdown & Engineering Pack:** Supports bold (`**text**`), italics (`*text*`), underline (`__text__`), highlight (`==text==`), checklists (`[ ]` / `[x]`), inline code (`` `code` ``), clickable links, LaTeX commands (`\alpha`, `\sum`, `\forall`), and chained sub/superscripts (`\sum_{i=1}^n x_i^2`).
  * **Smart Copy:** Click Copy for formatted Rich Text (ready for Word/Docs/Email), or `Shift + Click` to copy raw Markdown.
  * **Drag & Drop, Pinning, Locking & Ghost Notes:** Reposition freely, pin open, lock against accidental edits, or mark private notes as non-exportable.
  * **Visual Tracking Bar:** Color-coded markers along the viewport edge show note and bookmark positions across the document.
* **Export & Save Options:**
  * `Save`: Uses the File System Access API (reusing the active file handle to avoid duplicate downloads or conflicts with external download managers).
  * `Save As`: Saves a copy of the updated PDF structure.
  * `Burn-in Preview & Export`: Interactive modal preview to embed annotations directly into the PDF — choose **Native (Adobe)** annotations, **Drawn** boxes, or a **Clean** PDF. Supports full Unicode, LaTeX symbol expansion, and rich Markdown formatting in exported notes and text boxes.
  * `Save & Copy Notes`: Exports a new PDF copy while migrating local notes, bookmarks, and per-document settings to the new file.
* **OS-Aware Path Copying:** Click to copy the local Windows file path; Right-Click for the Linux/WSL path.
* **Theme-Ready Architecture:** Modular CSS with centralized semantic color tokens in `pdf/css/theme.css`.

### 🔍 Better Web Search (Global & PDF)

A multi-track search engine available both inside the PDF Viewer and on standard web pages.

* **Multi-Row Searching:** Search up to 5 distinct terms simultaneously, each with its own highlight color.
* **Geometry-Based PDF Search & Non-Blocking Engine:** Uses background text extraction + coordinate mapping for PDFs and `requestAnimationFrame` time-chunking on web pages so large documents never freeze the browser.
* **Per-Row Filters:** Toggle `Match Case` (`Aa`), `Whole Word` (`"W"`), and `Regular Expressions` (`.*`) independently per row.
* **CSS Highlight API:** Native browser highlighting without injecting `<mark>` DOM nodes, preventing layout shifts.
* **Smart Scrollbar Map:** Displays color-coded markers along the scrollbar edge for every match; click any marker to jump straight to that occurrence.

---

## ⌨️ Shortcuts & Usage

### General Navigation & PDF Actions

* **`H`**: Cycle through Header UI modes (`Fixed` → `Ghost` → `Minimal`).
* **`Alt` + `Left` / `Right Arrow`**: Dock the sidebar to the left or right side of the screen.
* **`Ctrl` + `+` / `-` / `0`** *(or **`Ctrl` + `Scroll`**)*: Zoom in, zoom out, or reset zoom (also zooms the Reference Preview independently when hovering over it).
* **`Arrow Keys`**: Navigate to the previous/next page (or scroll smoothly in Line Focus Mode).
* **`Shift` + `Scroll`**: Increase or decrease the Focus Mode area size.
* **`Ctrl` + `A`**: Select only PDF text content, ignoring UI chrome.
* **`Ctrl` + `Z`**: Undo annotation or drawing.
* **`Ctrl` + `Y`** *(or **`Ctrl` + `Shift` + `Z`**)*: Redo annotation or drawing.
* **`Ctrl` + `S`**: Save changes to the current file.
* **`Ctrl` + `Shift` + `S`**: Save As a new copy.

### Advanced Interactions (Previews, Notes & LaTeX)

* **`Shift` + `Click`**:
  * On an internal link, outline entry, figure, or bibliography item: Opens the **Reference Preview** window.
  * On a Note's **Copy** button: Copies raw Markdown instead of formatted Rich Text.
  * On a **LaTeX Symbol** button: Temporarily inverts the insert mode (`α` ↔ `\alpha`).
* **`Ctrl` + `Click`** *(or **`Cmd` + `Click`** on macOS)* on the PDF: Opens a quick menu to create a sticky note, bookmark, or text box at that spot.
* **Drag Note**: Click and hold the note pin to reposition it.
* **Delete Note**: Focus a note and press `Ctrl` + `Delete` / `Backspace`, or click the trash icon.

### Advanced Search

* **`Ctrl` + `F`**: Open the custom Multi-Track Search panel (pre-fills with any selected text). Pressing again while focused closes the panel.
* **`Enter`** / **`Shift` + `Enter`**: Jump to the next / previous result in the active search row.
* **`Up` / `Down Arrow`** *(when search input is unfocused)*: Cycle chronologically across all matched results from every row.
* **`Esc`**: Close the search panel and clear highlights.

---

## 🗺️ Roadmap

### Planned / Next
- [ ] **Split-Pane Sidebar:** `Shift + Click` any sidebar tab to split the sidebar vertically into two independent panels (e.g. Outline on top + Figures or LaTeX Palette on the bottom).
- [ ] **Dedicated Extension Options Page (`options.html`):** Per-site exclusion list for Web Search (e.g. Overleaf), cache/storage management, and global preferences.
- [ ] **Custom Themes & Color Picker:** User-selectable / custom CSS themes built on `theme.css` plus a full 2D color picker for annotation tools.
- [ ] **Search & Viewer QoL:** Optional accent-insensitive search, one-click toggle to disable the custom PDF viewer for a specific PDF, and center-snapping detent on the horizontal slider.
- [ ] **Visual Page Indicators:** Optional "eye" toggles to highlight detected Figures/Tables/Equations directly on the page and show Outline chapter markers on the lateral scrollbar.
- [ ] **Notes & Tools Enhancements:** Markdown headings (`#`, `##`, `###`) with clean title previews in the sidebar, plus a tool-lock toggle to keep tools active after use.

### Exploring / Future
- [ ] **Automatic Smart Links:** Turn unlinked text mentions (`Fig. 3`, `Eq. (2)`) in legacy PDFs into clickable previews when a unique caption exists and no native PDF link overlaps.
- [ ] **Opt-In Modular Plugins:** Keep the core viewer lightweight and offline-first while enabling optional modules (e.g. local ML-assisted layout extraction and opt-in BYOK / local AI summarization).
- [ ] **Running / Docked Notes & Firefox Compatibility.**

---

## 🛠️ Installation (Developer Mode)

1. Clone or download this repository.
2. Open Chrome or Edge and navigate to `chrome://extensions/`.
3. Enable **Developer mode** in the top-right corner.
4. Click **Load unpacked** and select the folder containing `manifest.json`.

**Troubleshooting `Ctrl + F`:**
In Developer Mode, the browser usually assigns `Ctrl + F` automatically. If it doesn't, open `chrome://extensions/shortcuts` and manually bind `Ctrl + F` to this extension.

---

## 🔗 Standalone Versions

This repository contains the integrated extension. The standalone versions are maintained separately:

* 📄 **[Better PDF Viewer (Standalone Viewer)](https://github.com/Chachisco/PDF_extension)**
* 🔍 **[Better Web Search (Standalone)](https://github.com/Chachisco/Search-Extension)**

*(Note: The custom multi-track search engine is not included in the standalone PDF Viewer repository.)*
