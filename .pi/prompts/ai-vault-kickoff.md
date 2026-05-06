---
description: Plan or implement a change to the AI vault package or external knowledge base
argument-hint: "[goal]"
---
Help me extend or use the AI vault workflow.

Goal: $@

Checklist:
1. Decide whether this belongs in the package repo (`.pi/`) or the external vault (`~/.local/share/ai_vault`).
2. Prefer the smallest change surface: prompt, skill, extension, theme, note, or todo.
3. For vault content, prefer the `ai_vault_*` tools or `/ai-vault-*` commands.
4. Keep changes searchable and commit-friendly.

At the end, summarize changed paths and how to test or reload.
