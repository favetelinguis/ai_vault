---
name: ai-vault-workflow
description: Helps maintain the Pi AI vault package in this repo and the external knowledge base in ~/.local/share/ai_vault. Use when adding prompts, skills, notes, todos, or vault automation.
---

# AI Vault Workflow

Use this skill when working on either:
- the Pi package in this repo, or
- the external vault at `~/.local/share/ai_vault`.

## Decide the target first

- Change `.pi/` in this repo when the request is about package behavior, commands, tools, themes, or reusable prompts/skills shipped with the package.
- Change `~/.local/share/ai_vault` when the request is about user knowledge, notes, todos, prompts, or local vault skills.

## Preferred vault surfaces

- notes → `notes/`
- todo lists → `todos/`
- quick capture or staging → `inbox/`
- local reusable skills → `.pi/skills/`
- local reusable prompts → `.pi/prompts/`
- local themes → `.pi/themes/`

## Workflow

1. Identify whether the change belongs in the package or the external vault.
2. Prefer the dedicated `ai_vault_*` tools or `/ai-vault-*` commands for vault operations.
3. Keep names searchable and stable.
4. For skills, keep the description specific so activation is reliable.
5. When creating or editing a vault skill, load and follow `py-skill-creator` from this package first.
6. If you create a new vault skill or prompt, explain whether `/reload` or `/ai-vault-reload` is needed.
7. Mention the resulting git commit when vault content changes.

## Rules

- Keep notes and skills in the external vault, not in this repo, unless they are package defaults.
- Prefer focused skills and prompts over one large multipurpose resource.
- Do not add skill scripts unless they are truly needed; if you do, use Python with `uv run` and PEP 723 metadata.
- Prefer the bundled `py-skill-creator` scripts for scaffolding and validating new vault-local skills.
- Keep UI changes lightweight and easy to disable.
