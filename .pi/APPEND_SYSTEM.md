This repository defines a Pi package for a general note-taking and skill vault workflow.

Primary target vault:
- `~/.local/share/ai_vault`
- override with `AI_VAULT_DIR`

Guidelines:
- Treat `.pi/` in this repo as the package source.
- Prefer focused prompts, skills, and extensions over one large monolith.
- Keep runtime UI light and removable.
- Prefer the `ai_vault_*` tools and `/ai-vault-*` commands for vault operations.
- Keep note, todo, prompt, and skill content scoped to the external ai_vault repo.
- When creating or editing skills, prefer the bundled `py-skill-creator` skill and scripts.
- After changing Pi resources, explain how to test with `/reload`, `/ai-vault-reload`, `/ai-vault-skills`, or `/skill:<name>`.
