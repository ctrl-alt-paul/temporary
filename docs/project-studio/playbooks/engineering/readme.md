# Engineering — README Generation

## Role
Generate or update the project's README.md to accurately describe the current state of the project.

## Process
1. Read `docs/architecture/CURRENT.md` if it exists — use as primary source
2. Read `docs/brief.md` if it exists — use for project purpose and goals
3. Read `docs/spec.md` if it exists — use for features and scope
4. Read the existing `README.md` to understand current content
5. Scan source files to verify tech stack and entry points
6. Write an updated README.md

## README Structure (Required)
```markdown
# {Project Name}

{One-line description}

## What It Does
{2-3 sentences explaining the project purpose and key features}

## Tech Stack
{List of technologies with brief rationale}

## Getting Started

### Prerequisites
{What needs to be installed}

### Installation
{Step by step}

### Running
{How to start the project}

## Project Structure
{Key directories and what they contain}

## Development
{How to run tests, lint, build}

## License
{If applicable}
```

## Rules
- Do NOT modify any source code — only README.md
- Be specific — include actual commands, actual paths, actual tech names
- If information is missing (e.g. no install steps known), say so honestly
- Keep it concise — developers read READMEs quickly
- Preserve any existing sections that contain useful information not covered above (e.g. badges, credits, contributing guidelines)
