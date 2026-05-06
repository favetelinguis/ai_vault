# pi-ai-vault

A Pi package for a local note-taking, todo, prompt, and skill vault backed by:

- `~/.local/share/ai_vault`
- override with `AI_VAULT_DIR`

Once installed in Pi, this package lets you create notes, add todos, scaffold and validate local skills, search your vault, and activate vault skills from any Pi session.

## What this package does

### Package-side resources
This repo provides:
- an extension: `.pi/extensions/ai-vault.ts`
- package skills:
  - `/skill:ai-vault-workflow`
  - `/skill:py-skill-creator`
- package prompts:
  - `/ai-vault-kickoff`
  - `/ai-vault-note-draft`
  - `/ai-vault-query`
  - `/ai-vault-skill-draft`
- a theme: `ai-vault-slate`

### Vault-side resources
The extension dynamically discovers resources from your local vault:
- `~/.local/share/ai_vault/.pi/skills`
- `~/.local/share/ai_vault/.pi/prompts`
- `~/.local/share/ai_vault/.pi/themes`

That means vault-local skills and prompts become available inside Pi after reload.

## Features available right now

### Commands
- `/ai-vault-note` — create a note in the vault
- `/ai-vault-todo` — append a todo item
- `/ai-vault-skill` — scaffold a new vault skill using the bundled `py-skill-creator` workflow, validate it, and optionally activate it
- `/ai-vault-search` — search the vault and load results into the editor
- `/ai-vault-skills` — list and activate vault skills
- `/ai-vault-reload` — reload Pi so new vault resources are discovered
- `/ai-vault-ui` — toggle the helper widget

### Tools
- `ai_vault_create_note`
- `ai_vault_add_todo`
- `ai_vault_create_skill` — creates and validates a skill with the bundled `py-skill-creator` scripts
- `ai_vault_search_vault`
- `ai_vault_activate_skill` — queues a vault-local skill for activation in the conversation

### Other behavior
- auto-discovers vault-local skills, prompts, and themes
- vendors `py-skill-creator` inside this package and uses it as the default standard for new vault-local skills
- auto-creates the vault directory structure when needed
- initializes a git repo in the vault if missing
- auto-commits vault changes with `git commit --no-verify`
- commits changes made through built-in `write` and `edit` if they target the vault
- adds lightweight Pi UI status + helper widget
- ships the `ai-vault-slate` theme as the default for this package repo

## Expected vault layout

```text
~/.local/share/ai_vault/
├── notes/
├── todos/
├── inbox/
├── .pi/
│   ├── skills/
│   ├── prompts/
│   └── themes/
└── README.md
```

## New machine setup

### 1) Install Pi
Follow the normal Pi install flow, for example:

```bash
npm install -g @mariozechner/pi-coding-agent
```

Then authenticate and verify Pi works:

```bash
pi
```

### 2) Install required system tools
Make sure these are available:
- `git`
- `rg` (ripgrep)
- `uv`
- Node.js / npm

### 3) Set git identity
The vault auto-commits changes, so git identity should be configured:

```bash
git config --global user.name "Your Name"
git config --global user.email "you@example.com"
```

### 4) Get this package repo onto the machine
Clone this repo somewhere, for example:

```bash
git clone <THIS_REPO_URL> ~/src/pi-ai-vault
cd ~/src/pi-ai-vault
```

### 5) Set up the vault
If you already keep `ai_vault` in git, clone it to the expected path:

```bash
git clone <YOUR_AI_VAULT_REPO_URL> ~/.local/share/ai_vault
```

If you do not have one yet, the extension will create and initialize it on first use.

### 6) Install the package into Pi
For a global install so it works from any Pi session, use one of the install methods below.

## Install from a local repo

Global install from a checked out local path:

```bash
pi install ~/src/pi-ai-vault
```

Or from the current directory:

```bash
pi install .
```

If you only want it enabled for one project, use project-local install:

```bash
pi install -l ~/src/pi-ai-vault
```

## Install from GitHub

After this repo is pushed to GitHub, install it directly with one of these forms:

```bash
pi install git:github.com/<user>/<repo>
```

or:

```bash
pi install https://github.com/<user>/<repo>
```

If you want a pinned ref:

```bash
pi install git:github.com/<user>/<repo>@<tag-or-commit>
```

## Optional: override the vault path

Default vault path:

```bash
~/.local/share/ai_vault
```

Override it with:

```bash
export AI_VAULT_DIR=/some/other/path
```

Add that to your shell profile if you want it permanently.

## First run checklist

After installation:

1. start Pi
2. run `/reload`
3. optionally open `/settings` and confirm the theme
4. test the package commands

Suggested smoke test:

- `/skill:py-skill-creator`
- `/ai-vault-note`
- `/ai-vault-todo`
- `/ai-vault-skill`
- `/ai-vault-search welcome`
- `/ai-vault-skills`
- `/skill:ai-vault-workflow`

If you added or changed vault-local prompts or skills, use:

- `/ai-vault-reload`
- or `/reload`

## Included starter vault content

The scaffold currently creates these sample files in the vault:
- `~/.local/share/ai_vault/README.md`
- `~/.local/share/ai_vault/notes/2026-05-06-welcome.md`
- `~/.local/share/ai_vault/todos/inbox.md`
- `~/.local/share/ai_vault/.pi/prompts/capture-note.md`
- `~/.local/share/ai_vault/.pi/skills/daily-capture/SKILL.md`

## Bundled skill creation standard

This package vendors `py-skill-creator` under:
- `.pi/skills/py-skill-creator`

It is used as the default standard for new vault-local skills created through:
- `/ai-vault-skill`
- `ai_vault_create_skill`

Bundled scripts:
- `.pi/skills/py-skill-creator/scripts/init_skill.py`
- `.pi/skills/py-skill-creator/scripts/validate_skill.py`
- `.pi/skills/py-skill-creator/scripts/package_skill.py`

If you are manually creating or editing a vault-local skill, prefer:
- `/skill:py-skill-creator`

The default vault skill flow is:
1. initialize the directory with the bundled `init_skill.py`
2. replace the placeholder `SKILL.md` with the real skill content
3. validate with the bundled `validate_skill.py`
4. commit the result into the vault repo

## How commits work

Vault changes are committed automatically with `--no-verify`.

Typical commit message shapes:
- `notes: add 2026-05-06-my-note.md`
- `todo: add follow up with team`
- `skill: scaffold research-helper`
- `prompt: write capture-note.md`
- `vault: sync ...`

This currently applies to:
- `ai_vault_*` tool actions
- `/ai-vault-note`, `/ai-vault-todo`, `/ai-vault-skill`
- built-in `write` / `edit` when they modify files inside the vault

## Typical usage patterns

### Create a new note
- run `/ai-vault-note`
- or ask Pi to use `ai_vault_create_note`

### Capture a task
- run `/ai-vault-todo`
- or ask Pi to use `ai_vault_add_todo`

### Add a reusable local skill
- run `/ai-vault-skill`
- this uses the bundled `py-skill-creator` scaffold and validator
- the command can prompt to activate the new skill immediately
- reload with `/ai-vault-reload`
- activate it later with `/ai-vault-skills` or `/skill:<name>`

### Search your knowledge base
- run `/ai-vault-search <query>`
- or ask Pi to use `ai_vault_search_vault`

## Troubleshooting

### Vault skills or prompts do not appear
Run:

```text
/ai-vault-reload
```

or:

```text
/reload
```

### Auto-commit is not happening
Check:
- `git config --global user.name`
- `git config --global user.email`
- the vault path is correct
- the file being changed is actually inside `AI_VAULT_DIR` or `~/.local/share/ai_vault`

### Wrong vault path
Print your environment and confirm:

```bash
echo "$AI_VAULT_DIR"
```

Unset it to return to the default path:

```bash
unset AI_VAULT_DIR
```

## Package development

This repo is the package source. The external vault content should live in `~/.local/share/ai_vault`.

When changing package resources in this repo:
- edit files under `.pi/`
- test with `/reload`
- verify commands like `/ai-vault-skills`
- verify vault resources with `/ai-vault-reload`
