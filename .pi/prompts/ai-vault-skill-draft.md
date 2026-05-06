---
description: Draft or scaffold a reusable skill in the local AI vault
argument-hint: "<skill-name> [purpose]"
---
Help me add or refine a skill in `~/.local/share/ai_vault/.pi/skills`.

Request: $@

Prefer:
- `ai_vault_create_skill` for scaffolding
- `/skill:py-skill-creator` as the default skill-authoring standard
- short descriptions with clear trigger conditions
- focused instructions over broad catch-all behavior

If the skill is new, tell me how to activate it from Pi.
