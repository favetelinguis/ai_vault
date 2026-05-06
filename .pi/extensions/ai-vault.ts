import { access, mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { homedir, tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { Type } from "typebox";
import {
	DEFAULT_MAX_BYTES,
	DEFAULT_MAX_LINES,
	formatSize,
	truncateHead,
	type ExtensionAPI,
	type ExtensionContext,
	withFileMutationQueue,
} from "@mariozechner/pi-coding-agent";

interface VaultSkill {
	name: string;
	path: string;
	description: string;
}

const DEFAULT_VAULT_DIR = join(homedir(), ".local", "share", "ai_vault");
const PACKAGE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const NOTE_FOLDERS = new Set(["notes", "inbox"]);
const SEARCH_SCOPES = new Set(["all", "notes", "todos", "skills", "prompts"]);

function expandHome(path: string): string {
	if (path === "~") return homedir();
	if (path.startsWith("~/")) return join(homedir(), path.slice(2));
	return path;
}

function getVaultDir(): string {
	return resolve(expandHome(process.env.AI_VAULT_DIR || DEFAULT_VAULT_DIR));
}

function getVaultPaths() {
	const vaultDir = getVaultDir();
	const piDir = join(vaultDir, ".pi");
	return {
		vaultDir,
		notesDir: join(vaultDir, "notes"),
		todosDir: join(vaultDir, "todos"),
		inboxDir: join(vaultDir, "inbox"),
		piDir,
		skillsDir: join(piDir, "skills"),
		promptsDir: join(piDir, "prompts"),
		themesDir: join(piDir, "themes"),
	};
}

function getBundledSkillCreatorPaths() {
	const skillDir = join(PACKAGE_DIR, ".pi", "skills", "py-skill-creator");
	const scriptsDir = join(skillDir, "scripts");
	return {
		skillDir,
		referencesDir: join(skillDir, "references"),
		initScript: join(scriptsDir, "init_skill.py"),
		validateScript: join(scriptsDir, "validate_skill.py"),
		packageScript: join(scriptsDir, "package_skill.py"),
	};
}

function slugify(input: string): string {
	return input
		.toLowerCase()
		.trim()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.replace(/--+/g, "-")
		.slice(0, 64);
}

function summarizeText(input: string, max = 60): string {
	const cleaned = input.replace(/\s+/g, " ").trim();
	if (!cleaned) return "update";
	return cleaned.length <= max ? cleaned : `${cleaned.slice(0, max - 3).trimEnd()}...`;
}

function titleFromSlug(slug: string): string {
	return slug
		.split("-")
		.filter(Boolean)
		.map((part) => part.charAt(0).toUpperCase() + part.slice(1))
		.join(" ");
}

function toIsoDay(date = new Date()): string {
	return date.toISOString().slice(0, 10);
}

function toIsoMinute(date = new Date()): string {
	return date.toISOString().slice(0, 16);
}

function resolveVaultTarget(targetPath: string, baseDir?: string): string {
	const expanded = expandHome(targetPath);
	return baseDir ? resolve(baseDir, expanded) : resolve(expanded);
}

function isInsideVault(targetPath: string, baseDir?: string): boolean {
	const vaultDir = getVaultDir();
	const resolved = resolveVaultTarget(targetPath, baseDir);
	return resolved === vaultDir || resolved.startsWith(`${vaultDir}/`);
}

async function pathExists(path: string): Promise<boolean> {
	try {
		await access(path);
		return true;
	} catch {
		return false;
	}
}

async function ensureVaultReady(pi: ExtensionAPI): Promise<void> {
	const paths = getVaultPaths();
	await mkdir(paths.notesDir, { recursive: true });
	await mkdir(paths.todosDir, { recursive: true });
	await mkdir(paths.inboxDir, { recursive: true });
	await mkdir(paths.skillsDir, { recursive: true });
	await mkdir(paths.promptsDir, { recursive: true });
	await mkdir(paths.themesDir, { recursive: true });

	if (!(await pathExists(join(paths.vaultDir, ".git")))) {
		await pi.exec("git", ["init"], { cwd: paths.vaultDir });
	}
}

async function commitVaultChanges(pi: ExtensionAPI, message: string): Promise<{ committed: boolean; message: string }> {
	const { vaultDir } = getVaultPaths();
	const status = await pi.exec("git", ["status", "--porcelain"], { cwd: vaultDir });
	if (status.code !== 0 || status.stdout.trim().length === 0) {
		return { committed: false, message };
	}

	await pi.exec("git", ["add", "-A"], { cwd: vaultDir });
	const commit = await pi.exec("git", ["commit", "--no-verify", "-m", message], { cwd: vaultDir });
	return { committed: commit.code === 0, message };
}

function makeNotePath(title: string, folder: string): string {
	const safeFolder = NOTE_FOLDERS.has(folder) ? folder : "notes";
	const baseDir = safeFolder === "inbox" ? getVaultPaths().inboxDir : getVaultPaths().notesDir;
	const slug = slugify(title) || `note-${Date.now()}`;
	return join(baseDir, `${toIsoDay()}-${slug}.md`);
}

function buildNote(title: string, body?: string): string {
	const now = new Date().toISOString();
	const content = body?.trim();
	return `---\ntitle: ${JSON.stringify(title)}\ncreated: ${JSON.stringify(now)}\n---\n\n# ${title}\n\n${content ? `${content}\n` : ""}`;
}

function buildSkill(name: string, description: string): string {
	const title = titleFromSlug(name);
	const trigger = description.charAt(0).toLowerCase() + description.slice(1);
	return `---\nname: ${name}\ndescription: ${JSON.stringify(description)}\n---\n\n# ${title}\n\nUse this skill when ${trigger}\n\n## Workflow\n\n1. Clarify the user goal and the expected output.\n2. Read only the notes, prompts, files, or references needed for this task.\n3. Perform the smallest useful change or produce the smallest useful output.\n4. Summarize what changed and what to do next.\n\n## Authoring notes\n\n- Keep the skill body concise and focused.\n- Use \`references/\` only when extra detail is needed.\n- If scripts are needed, use Python with \`uv run\` and PEP 723 inline metadata.\n`;
}

async function scaffoldVaultSkill(pi: ExtensionAPI, name: string, description: string) {
	await ensureVaultReady(pi);
	const { skillsDir } = getVaultPaths();
	const { initScript, validateScript } = getBundledSkillCreatorPaths();
	const skillDir = join(skillsDir, name);
	const skillPath = join(skillDir, "SKILL.md");

	const initResult = await pi.exec("uv", ["run", initScript, name, "--path", skillsDir, "--no-example-script"], {
		cwd: PACKAGE_DIR,
	});
	if (initResult.code !== 0) {
		throw new Error(initResult.stderr.trim() || initResult.stdout.trim() || `Failed to initialize skill ${name}`);
	}

	await withFileMutationQueue(skillPath, async () => {
		await writeFile(skillPath, buildSkill(name, description), "utf8");
	});

	const validateResult = await pi.exec("uv", ["run", validateScript, skillDir], { cwd: PACKAGE_DIR });
	if (validateResult.code !== 0) {
		throw new Error(validateResult.stderr.trim() || validateResult.stdout.trim() || `Validation failed for ${name}`);
	}

	return {
		skillDir,
		skillPath,
		validationMessage: validateResult.stdout.trim() || "Valid",
	};
}

function commitMessageForPath(path: string, action: string, baseDir?: string): string {
	const relativePath = relative(getVaultDir(), resolveVaultTarget(path, baseDir));
	if (relativePath.startsWith("notes/")) return `notes: ${action} ${relativePath.replace(/^notes\//, "")}`;
	if (relativePath.startsWith("inbox/")) return `notes: ${action} ${relativePath.replace(/^inbox\//, "inbox/")}`;
	if (relativePath.startsWith("todos/")) return `todo: ${action} ${relativePath.replace(/^todos\//, "")}`;
	if (relativePath.startsWith(".pi/skills/")) {
		const skillName = relativePath.split("/")[2] || "skill";
		return `skill: ${action} ${skillName}`;
	}
	if (relativePath.startsWith(".pi/prompts/")) return `prompt: ${action} ${relativePath.split("/").pop() || relativePath}`;
	return `vault: ${action} ${relativePath}`;
}

function extractDescription(skillFile: string): string {
	const match = skillFile.match(/^description:\s*(.+)$/m);
	if (!match) return "";
	return match[1]!.trim().replace(/^"|"$/g, "");
}

async function listVaultSkills(): Promise<VaultSkill[]> {
	const { skillsDir } = getVaultPaths();
	if (!(await pathExists(skillsDir))) return [];

	const entries = await readdir(skillsDir, { withFileTypes: true });
	const skills: VaultSkill[] = [];
	for (const entry of entries) {
		if (!entry.isDirectory()) continue;
		const skillPath = join(skillsDir, entry.name, "SKILL.md");
		if (!(await pathExists(skillPath))) continue;
		const content = await readFile(skillPath, "utf8");
		skills.push({
			name: entry.name,
			path: skillPath,
			description: extractDescription(content),
		});
	}

	return skills.sort((a, b) => a.name.localeCompare(b.name));
}

async function activateVaultSkill(pi: ExtensionAPI, name: string, extraArgs?: string, deliverAs?: "followUp"): Promise<boolean> {
	const skills = await listVaultSkills();
	const skill = skills.find((item) => item.name === name);
	if (!skill) return false;
	const content = await readFile(skill.path, "utf8");
	const prompt = `${content}${extraArgs?.trim() ? `\n\nUser: ${extraArgs.trim()}` : ""}`;
	if (deliverAs) {
		pi.sendUserMessage(prompt, { deliverAs });
	} else {
		pi.sendUserMessage(prompt);
	}
	return true;
}

async function searchVault(pi: ExtensionAPI, query: string, scope: string): Promise<string> {
	const paths = getVaultPaths();
	const normalizedScope = SEARCH_SCOPES.has(scope) ? scope : "all";
	const roots = normalizedScope === "all"
		? [paths.notesDir, paths.todosDir, paths.inboxDir, paths.skillsDir, paths.promptsDir]
		: normalizedScope === "notes"
			? [paths.notesDir, paths.inboxDir]
			: normalizedScope === "todos"
				? [paths.todosDir]
				: normalizedScope === "skills"
					? [paths.skillsDir]
					: [paths.promptsDir];

	const existingRoots = [] as string[];
	for (const root of roots) {
		if (await pathExists(root)) existingRoots.push(root);
	}
	if (existingRoots.length === 0) {
		return `No searchable paths found in ${paths.vaultDir}`;
	}

	const result = await pi.exec(
		"rg",
		["-n", "--hidden", "--glob", "!.git", "--glob", "!node_modules", query, ...existingRoots],
		{ cwd: paths.vaultDir },
	);

	const raw = result.stdout.trim();
	if (!raw) return `No matches for ${JSON.stringify(query)} in scope ${normalizedScope}.`;

	const truncation = truncateHead(raw, {
		maxLines: DEFAULT_MAX_LINES,
		maxBytes: DEFAULT_MAX_BYTES,
	});
	let output = truncation.content;
	if (truncation.truncated) {
		const tempDir = await mkdtemp(join(tmpdir(), "ai-vault-search-"));
		const tempFile = join(tempDir, "results.txt");
		await writeFile(tempFile, raw, "utf8");
		output += `\n\n[Search output truncated: ${truncation.outputLines} of ${truncation.totalLines} lines (${formatSize(truncation.outputBytes)} of ${formatSize(truncation.totalBytes)}). Full output saved to: ${tempFile}]`;
	}
	return output;
}

export default function aiVaultExtension(pi: ExtensionAPI) {
	let helperVisible = true;
	let working = false;
	let lastPromptSummary = "";

	const refreshUi = (ctx: ExtensionContext) => {
		if (!ctx.hasUI) return;
		const vaultDir = getVaultDir();
		const model = ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : "no-model";
		ctx.ui.setStatus("ai-vault", `ai_vault · ${working ? "working" : "ready"} · ${model} · ${pi.getThinkingLevel()}`);
		ctx.ui.setWidget(
			"ai-vault-helper",
			helperVisible
				? [
					`AI vault: ${vaultDir}`,
					"Try /ai-vault-note, /ai-vault-todo, /ai-vault-skill, /ai-vault-search, /ai-vault-skills, /ai-vault-reload",
					"Use /skill:py-skill-creator for manual skill authoring help",
				]
				: undefined,
		);
		ctx.ui.setTitle(`pi • ai_vault • ${vaultDir}`);
	};

	pi.on("resources_discover", async () => {
		const paths = getVaultPaths();
		const skillPaths = (await pathExists(paths.skillsDir)) ? [paths.skillsDir] : [];
		const promptPaths = (await pathExists(paths.promptsDir)) ? [paths.promptsDir] : [];
		const themePaths = (await pathExists(paths.themesDir)) ? [paths.themesDir] : [];
		return { skillPaths, promptPaths, themePaths };
	});

	pi.on("before_agent_start", async (event, ctx) => {
		lastPromptSummary = summarizeText(event.prompt || "vault update");
		return {
			systemPrompt: `${event.systemPrompt}\n\nAI vault guidance:\n- Prefer ai_vault_* tools for notes, todos, and skill scaffolding in ${getVaultDir()}.\n- Keep vault changes under ${getVaultDir()} and let the extension commit them when possible.\n- If a local vault skill is relevant, search or activate it before reinventing the workflow.\n- When creating or editing skills for ${getVaultDir()}/.pi/skills, load and follow the bundled \`py-skill-creator\` skill first.`,
		};
	});

	pi.on("session_start", async (_event, ctx) => {
		if (!ctx.hasUI) return;
		ctx.ui.setWorkingIndicator({ frames: ["·  ", "•• ", "•••", " ••"], intervalMs: 120 });
		refreshUi(ctx);
	});

	pi.on("agent_start", async (_event, ctx) => {
		working = true;
		refreshUi(ctx);
	});

	pi.on("agent_end", async (_event, ctx) => {
		working = false;
		refreshUi(ctx);
		if (!(await pathExists(getVaultDir()))) return;
		await commitVaultChanges(pi, `vault: sync ${lastPromptSummary}`);
	});

	pi.on("model_select", async (_event, ctx) => refreshUi(ctx));
	pi.on("thinking_level_select", async (_event, ctx) => refreshUi(ctx));

	pi.on("tool_result", async (event, ctx) => {
		if (event.isError) return;
		if (event.toolName !== "write" && event.toolName !== "edit") return;
		const input = event.input as { path?: string } | undefined;
		if (!input?.path || !isInsideVault(input.path, ctx.cwd)) return;
		await ensureVaultReady(pi);
		const message = commitMessageForPath(input.path, event.toolName === "write" ? "write" : "update", ctx.cwd);
		const result = await commitVaultChanges(pi, message);
		if (result.committed && ctx.hasUI) {
			ctx.ui.notify(`Committed vault change: ${message}`, "info");
		}
	});

	pi.registerCommand("ai-vault-ui", {
		description: "Toggle the AI vault helper widget",
		handler: async (_args, ctx) => {
			helperVisible = !helperVisible;
			refreshUi(ctx);
			ctx.ui.notify(helperVisible ? "AI vault helper enabled" : "AI vault helper hidden", "info");
		},
	});

	pi.registerCommand("ai-vault-reload", {
		description: "Reload Pi resources so newly added AI vault skills and prompts are discovered",
		handler: async (_args, ctx) => {
			await ctx.reload();
			return;
		},
	});

	pi.registerCommand("ai-vault-note", {
		description: "Create a note in the AI vault: /ai-vault-note [title]",
		handler: async (args, ctx) => {
			await ensureVaultReady(pi);
			const title = args?.trim() || (await ctx.ui.input("Note title", "title"));
			if (!title) return;
			const body = await ctx.ui.editor("Note body", "");
			if (body === undefined) return;
			const notePath = makeNotePath(title, "notes");
			await withFileMutationQueue(notePath, async () => {
				await mkdir(dirname(notePath), { recursive: true });
				await writeFile(notePath, buildNote(title, body), "utf8");
			});
			const message = commitMessageForPath(notePath, "add");
			const result = await commitVaultChanges(pi, message);
			ctx.ui.notify(result.committed ? `Created note and committed: ${message}` : `Created note: ${notePath}`, "info");
		},
	});

	pi.registerCommand("ai-vault-todo", {
		description: "Append a todo item to AI vault todos/inbox.md",
		handler: async (args, ctx) => {
			await ensureVaultReady(pi);
			const text = args?.trim() || (await ctx.ui.input("Todo item", "task"));
			if (!text) return;
			const todoPath = join(getVaultPaths().todosDir, "inbox.md");
			await withFileMutationQueue(todoPath, async () => {
				await mkdir(dirname(todoPath), { recursive: true });
				const existing = (await pathExists(todoPath)) ? await readFile(todoPath, "utf8") : "# Inbox Todos\n\n";
				const line = `- [ ] ${text} _(added ${toIsoMinute()})_`;
				const next = `${existing.trimEnd()}\n${line}\n`;
				await writeFile(todoPath, next, "utf8");
			});
			const message = commitMessageForPath(todoPath, `add ${summarizeText(text, 40)}`);
			const result = await commitVaultChanges(pi, message);
			ctx.ui.notify(result.committed ? `Added todo and committed: ${message}` : "Added todo", "info");
		},
	});

	pi.registerCommand("ai-vault-skill", {
		description: "Create a new AI vault skill scaffold using the bundled py-skill-creator standard",
		handler: async (args, ctx) => {
			await ensureVaultReady(pi);
			const rawName = args?.trim() || (await ctx.ui.input("Skill name", "my-skill"));
			if (!rawName) return;
			const name = slugify(rawName);
			if (!name) {
				ctx.ui.notify("Skill name must contain letters or numbers", "warning");
				return;
			}
			const description = await ctx.ui.input("Skill description", "what this skill does and when to use it");
			if (!description) return;
			try {
				const { skillPath, validationMessage } = await scaffoldVaultSkill(pi, name, description);
				const message = commitMessageForPath(skillPath, "scaffold");
				const result = await commitVaultChanges(pi, message);
				ctx.ui.notify(
					result.committed
						? `Created skill with py-skill-creator and committed: ${message}`
						: `Created skill with py-skill-creator: ${name}`,
					"info",
				);
				ctx.ui.notify(`Skill validation: ${validationMessage}`, "info");
			} catch (error) {
				ctx.ui.notify(error instanceof Error ? error.message : String(error), "error");
				return;
			}
			const activate = await ctx.ui.confirm("Activate skill now?", `Load ${name} into the conversation now?`);
			if (activate) {
				await activateVaultSkill(pi, name);
			}
		},
	});

	pi.registerCommand("ai-vault-search", {
		description: "Search the AI vault: /ai-vault-search <query>",
		handler: async (args, ctx) => {
			const query = args?.trim() || (await ctx.ui.input("Search AI vault", "query"));
			if (!query) return;
			const results = await searchVault(pi, query, "all");
			ctx.ui.setEditorText(results);
			ctx.ui.notify(`Search results loaded into editor for ${JSON.stringify(query)}`, "info");
		},
	});

	pi.registerCommand("ai-vault-skills", {
		description: "List or activate skills from the AI vault",
		handler: async (args, ctx) => {
			const skills = await listVaultSkills();
			if (skills.length === 0) {
				ctx.ui.notify("No AI vault skills found", "warning");
				return;
			}

			const requested = args?.trim();
			if (requested) {
				const [name, ...rest] = requested.split(/\s+/);
				const ok = await activateVaultSkill(pi, name || "", rest.join(" "));
				ctx.ui.notify(ok ? `Activated skill: ${name}` : `Skill not found: ${name}`, ok ? "info" : "warning");
				return;
			}

			const labels = skills.map((skill) => `${skill.name}${skill.description ? ` — ${skill.description}` : ""}`);
			const choice = await ctx.ui.select("Activate an AI vault skill", labels);
			if (!choice) return;
			const selected = skills[labels.indexOf(choice)];
			if (!selected) return;
			await activateVaultSkill(pi, selected.name);
			ctx.ui.notify(`Activated skill: ${selected.name}`, "info");
		},
	});

	pi.registerTool({
		name: "ai_vault_create_note",
		label: "AI Vault Create Note",
		description: "Create a new markdown note in the AI vault under notes/ or inbox/ and commit it to git.",
		promptSnippet: "Create markdown notes in the AI vault and commit them to the vault git repo",
		promptGuidelines: ["Use ai_vault_create_note when the user wants a new vault note instead of a generic file write."],
		parameters: Type.Object({
			title: Type.String({ description: "Note title" }),
			body: Type.Optional(Type.String({ description: "Markdown note body" })),
			folder: Type.Optional(Type.String({ description: "Target folder: notes or inbox" })),
		}),
		async execute(_toolCallId, params) {
			await ensureVaultReady(pi);
			const notePath = makeNotePath(params.title, params.folder || "notes");
			await withFileMutationQueue(notePath, async () => {
				await mkdir(dirname(notePath), { recursive: true });
				await writeFile(notePath, buildNote(params.title, params.body), "utf8");
			});
			const message = commitMessageForPath(notePath, "add");
			const commit = await commitVaultChanges(pi, message);
			return {
				content: [{ type: "text", text: `Created note at ${notePath}${commit.committed ? ` and committed: ${message}` : ""}` }],
				details: { path: notePath, commit: commit.committed ? message : undefined },
			};
		},
	});

	pi.registerTool({
		name: "ai_vault_add_todo",
		label: "AI Vault Add Todo",
		description: "Append a todo item to the AI vault and commit the change.",
		promptSnippet: "Append todo items to the AI vault and commit them to git",
		promptGuidelines: ["Use ai_vault_add_todo when the user wants a durable task captured in the AI vault."],
		parameters: Type.Object({
			text: Type.String({ description: "Todo item text" }),
			list: Type.Optional(Type.String({ description: "Todo list filename without extension" })),
		}),
		async execute(_toolCallId, params) {
			await ensureVaultReady(pi);
			const fileName = `${slugify(params.list || "inbox") || "inbox"}.md`;
			const todoPath = join(getVaultPaths().todosDir, fileName);
			await withFileMutationQueue(todoPath, async () => {
				await mkdir(dirname(todoPath), { recursive: true });
				const existing = (await pathExists(todoPath)) ? await readFile(todoPath, "utf8") : `# ${titleFromSlug(fileName.replace(/\.md$/, ""))} Todos\n\n`;
				const next = `${existing.trimEnd()}\n- [ ] ${params.text} _(added ${toIsoMinute()})_\n`;
				await writeFile(todoPath, next, "utf8");
			});
			const message = commitMessageForPath(todoPath, `add ${summarizeText(params.text, 40)}`);
			const commit = await commitVaultChanges(pi, message);
			return {
				content: [{ type: "text", text: `Added todo to ${todoPath}${commit.committed ? ` and committed: ${message}` : ""}` }],
				details: { path: todoPath, commit: commit.committed ? message : undefined },
			};
		},
	});

	pi.registerTool({
		name: "ai_vault_create_skill",
		label: "AI Vault Create Skill",
		description: "Scaffold a new local skill in the AI vault using the bundled py-skill-creator workflow and commit it to git.",
		promptSnippet: "Scaffold reusable AI vault skills under .pi/skills with the bundled py-skill-creator standard and commit them to the vault repo",
		promptGuidelines: ["Use ai_vault_create_skill when the user wants a new reusable vault skill, and prefer its py-skill-creator-based scaffold over ad hoc file creation."],
		parameters: Type.Object({
			name: Type.String({ description: "Skill name in hyphen-case" }),
			description: Type.String({ description: "What the skill does and when to use it" }),
		}),
		async execute(_toolCallId, params) {
			const safeName = slugify(params.name) || `skill-${Date.now()}`;
			const { skillPath, validationMessage } = await scaffoldVaultSkill(pi, safeName, params.description);
			const message = commitMessageForPath(skillPath, "scaffold");
			const commit = await commitVaultChanges(pi, message);
			return {
				content: [{
					type: "text",
					text: `Created skill ${safeName} at ${skillPath}${commit.committed ? ` and committed: ${message}` : ""}. Validation: ${validationMessage}`,
				}],
				details: { path: skillPath, commit: commit.committed ? message : undefined, validation: validationMessage },
			};
		},
	});

	pi.registerTool({
		name: "ai_vault_search_vault",
		label: "AI Vault Search",
		description: "Search notes, todos, prompts, and skills in the AI vault.",
		promptSnippet: "Search the AI vault knowledge base by keyword across notes, todos, prompts, and skills",
		promptGuidelines: ["Use ai_vault_search_vault before guessing what already exists in the vault."],
		parameters: Type.Object({
			query: Type.String({ description: "Search query" }),
			scope: Type.Optional(Type.String({ description: "all, notes, todos, skills, or prompts" })),
		}),
		async execute(_toolCallId, params) {
			const results = await searchVault(pi, params.query, params.scope || "all");
			return {
				content: [{ type: "text", text: results }],
				details: { query: params.query, scope: params.scope || "all" },
			};
		},
	});

	pi.registerTool({
		name: "ai_vault_activate_skill",
		label: "AI Vault Activate Skill",
		description: "Load a local AI vault skill into the conversation.",
		promptSnippet: "Activate a local AI vault skill by name and inject its instructions into the conversation",
		promptGuidelines: ["Use ai_vault_activate_skill when the vault already contains a matching skill and you want to load it immediately."],
		parameters: Type.Object({
			name: Type.String({ description: "Skill name" }),
			arguments: Type.Optional(Type.String({ description: "Optional arguments to append as User: ..." })),
		}),
		async execute(_toolCallId, params) {
			const ok = await activateVaultSkill(pi, params.name, params.arguments, "followUp");
			return {
				content: [{ type: "text", text: ok ? `Queued activation for skill ${params.name}.` : `Skill not found: ${params.name}` }],
				details: { name: params.name, queued: ok },
			};
		},
	});
}
