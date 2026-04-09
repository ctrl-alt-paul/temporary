# Playbooks Wireframes

Interactive HTML wireframes for the Project Studio Playbooks experience.

## Pages

| Page | File | Description |
|------|------|-------------|
| Landing Hub | [index.html](index.html) | Overview dashboard with playbook health stats, department breakdown, and navigation to all wireframe pages |
| Library | [playbooks-library-wireframe.html](playbooks-library-wireframe.html) | Browsable library with search, filter, department grouping, status indicators, and AI quality scores |
| Detail | [playbook-detail-wireframe.html](playbook-detail-wireframe.html) | Single playbook view with preview/edit/diff/history tabs, unsaved changes state, and version tracking |
| AI Review | [playbook-ai-review-wireframe.html](playbook-ai-review-wireframe.html) | Model selection, review-only vs review+draft modes, structured findings, and diff preview before apply |
| Mobile | [playbook-mobile-wireframe.html](playbook-mobile-wireframe.html) | Three phone-frame mockups showing library, detail, and AI review adapted for small screens |

## Design Notes

- Dark theme with neon accents per Project Studio design system
- All files are self-contained HTML with inline CSS — no external dependencies
- Responsive breakpoints: mobile (<500px), large mobile (500-768px), desktop (>768px)
- Interactive elements: tab switching, model/mode selection, edit toggle
- Realistic content derived from actual playbooks in this repository
