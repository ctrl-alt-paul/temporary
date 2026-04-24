# Design — Interactive Wireframe

## Purpose
Build a standalone, interactive HTML wireframe that the CEO can review visually before engineering begins. This wireframe becomes the visual reference that engineering matches during build.

## Inputs
- Product spec (`docs/spec.md`) — all screens, features, user flows
- Visual system docs (`docs/design/visual-system.md`) — exact colours, typography, spacing tokens
- Component docs (`docs/design/components.md`) — component hierarchy, states, variants
- Layout docs (`docs/design/layouts.md`) — screen structure descriptions
- Project Index (`docs/INDEX.md` — provided in your prompt)

## Output (Non-Negotiable)

⚠️ **File location is CRITICAL — validation WILL fail if files are in the wrong place.**

Write files to **exactly** `{PROJECT_DIRECTORY}/docs/design/wireframes/`:
```
{PROJECT_DIRECTORY}/docs/design/wireframes/
├── index.html    ← REQUIRED (validation checks this exact path)
├── styles.css    ← REQUIRED (linked from index.html)
└── wireframe.js  ← Optional (only if JS exceeds ~30 lines inline)
```

- `index.html` — main wireframe file (structure + content)
- `styles.css` — all CSS (design tokens, layout, components, responsive)
- `wireframe.js` — page switching, interactive elements (optional, inline in HTML if small)

**Do NOT** create files anywhere else first and move them. Write directly to `docs/design/wireframes/`.

**Your response is a SHORT SUMMARY** (under 500 words): screens covered, key design decisions, here.now URL.

## What to Build

### Coverage — ALL screens
The wireframe must cover every screen and major view described in the spec:
- Every page/route the app has
- Every tab within pages
- Key states: empty, loaded, error (where practical)
- Mobile layout if spec requires responsive design

### Navigation Pattern
Choose based on the app's structure:
- **Multi-page app** → sidebar navigation with page links
- **Single-page with sections** → tab bar navigation
- **Dashboard** → sidebar + header combination
- **Mobile-first** → bottom tab bar or hamburger menu

Implement navigation using this pattern:
```html
<nav>
  <a class="nav-link active" data-page="dashboard">Dashboard</a>
  <a class="nav-link" data-page="settings">Settings</a>
</nav>
<div class="page active" id="page-dashboard">...</div>
<div class="page" id="page-settings">...</div>
```

### Design Tokens — Use Exact Values
Read `docs/design/visual-system.md` and use the exact CSS custom properties defined there. Do NOT invent your own colours or spacing. Example:
```css
:root {
  /* Copy these from visual-system.md */
  --bg-primary: #0a0e17;
  --accent-cyan: #22d3ee;
  /* etc. */
}
```

### Interactive Elements
Make these work where present in the spec:
- Tab switching (show/hide content panels)
- Toggle switches (on/off visual state)
- Expandable/collapsible sections
- Dropdown menus (visual only, no real data)
- Modal dialogs (show/hide on button click)
- Hover states on buttons and links

### Visual Quality
- **CEO-grade polish** — this is a presentation, not a sketch
- Use glassmorphism, subtle gradients, glow effects where the design system calls for them
- Proper spacing, alignment, typography hierarchy
- Neon accents and dark themes if the design system specifies them
- Realistic placeholder data (not "Lorem ipsum" — use contextually appropriate sample data)

## File Rules

### Size Limits
- Max **300 lines per write call** — split larger writes into multiple calls
- Max **500 lines per file** — split into HTML + CSS + JS if needed
- After every write, verify: `cat {file} | wc -l`
- If a single file would exceed 500 lines, split CSS into `styles.css` and keep `index.html` for structure + JS

### File Structure
```
docs/design/wireframes/
├── index.html    (HTML structure + inline JS for interactions)
├── styles.css    (all CSS — tokens, layout, components, responsive)
└── wireframe.js  (optional — only if JS exceeds ~30 lines inline)
```

The `index.html` must link to `styles.css` via `<link rel="stylesheet" href="styles.css">`.

### Writing Strategy
1. Write `styles.css` first (design tokens + all component styles)
2. Verify line count
3. Write `index.html` in chunks if needed (first 300 lines, verify, append rest)
4. Verify final line counts for all files

## Publishing

After writing all wireframe files, publish the **wireframes directory only** via the `publish_static_site` toolbelt tool:

```
publish_static_site(project_id="<this project's id>", dir="docs/design/wireframes")
```

The tool returns `{ url, stdout }` — use the `url` value as the published preview link.

⚠️ **Publish ONLY `docs/design/wireframes/`** — never the project root or any parent directory. The tool uploads the entire directory you point it at and rejects absolute paths or any path that escapes the project root.

Include the published URL in your response summary as:
```
**Wireframe:** https://xxx.here.now/
```

If the tool returns an error (network issue, missing binary, etc.), note the failure but do not retry. The local files are the primary deliverable.

## Do NOT
- Use any frameworks (React, Vue, Tailwind CDN, etc.) — pure HTML/CSS/JS only
- Use external fonts or CDN resources — the wireframe must work offline
- Start HTTP servers or listen on ports
- Run git commands
- Create files outside `docs/design/wireframes/`
- Include real API calls or backend logic
- Write the full wireframe content in your response — it goes in the files

## Completion Marker (Non-Negotiable)
Your response MUST end with `<!--TASK_COMPLETE-->` on its own line.
