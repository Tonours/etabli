/**
 * Decides whether a Bash command only reads. Programs are allowed by name and
 * the shell syntax around them is parsed, so a loop, a variable or a pipe does
 * not matter. An unknown program, a write, or a form the parser does not know
 * is refused.
 *
 * In the text of a word, `\0` marks an expansion: the program receives something
 * the parser does not know there. `x\0` is one that is never empty.
 */

const words = (text) => new Set(text.trim().split(/\s+/));

/** No option of these writes a file or runs another program. */
const READERS = words(`
	basename cat cd cmp cut dirname du echo grep head ls paste pwd readlink realpath sha256sum shasum stat tail tr wc
	which
`);
const RTK_FILTERS = words("gh git ls wc");
const SYSTEM_BIN = /^\/(?:s?bin|usr\/s?bin|usr\/local\/bin|opt\/homebrew\/bin)\/[^/]+$/;

const GIT_READS = words(`
	--version cat-file check-ignore diff grep log ls-files ls-tree merge-base rev-list rev-parse show status
`);
const GIT_FETCH_FLAGS = words("-q --quiet --dry-run");
const GIT_BRANCH_ARGS = words("--all --contains --list --remotes --show-current --verbose -a -r -v -vv");
/** Git accepts any unambiguous prefix, so `--open-files-in-page` runs a pager command too. */
const GIT_UNSAFE_LONG_OPTIONS = ["output", "ext-diff", "textconv", "filters", "open-files-in-pager", "show-signature", "help"];

const GH_READS = new Set([
	"--version", "auth status", "issue list", "issue view", "label list", "pr checks", "pr diff", "pr list", "pr status",
	"pr view", "release list", "release view", "repo view", "run list", "run view", "search", "workflow list", "workflow view",
]);
const GH_WRITE_ARG = /^--(?:method|raw-field|field|input|web)(?:=|$)|^-[^-=]*[XfFw]/;
/** jq reads it through `env` and `$ENV`, also from a module. */
const READS_ENVIRONMENT = /\b(?:env|include|import)\b|\$ENV\b|\0/;

/** Claude Code runs its own `find`, where `-rm` deletes. */
const FIND_ACTIONS = words("-delete -rm -exec -execdir -ok -okdir -fprint -fprint0 -fprintf -fls");
const RG_EXEC_OPTION = /^--(?:pre|hostname-bin|search-zip)(?:=|$)|^-[^-]*z/;
/** `-k` and `-t` take the rest of the word as their value. */
const SORT_OPTION = /^-[bdfghinrsuVM]*(?:[kt]|$)/;

/**
 * Some versions of sed end the text at a delimiter inside a bracket and others do
 * not, so that form is refused. A `]` right after `[` or `[^` closes nothing.
 */
const sedText = (end) => String.raw`(?:\\[^\n]|\[\^?\]?(?:\[:\w+:\]|(?!${end})[^\]\[\\\n])*(?<!\[\^?)\]|(?!${end})[^\\\n[])*`;
const SED_ADDRESS = String.raw`(?:\d+|\$|/${sedText("/")}/I?)`;
const SED_SUBSTITUTE = String.raw`s(?<end>[/|,#@%:!~+])${sedText(String.raw`\k<end>`)}\k<end>${sedText(String.raw`\k<end>`)}\k<end>[gpiI\d]*`;
const SED_PRINTS = new RegExp(
	String.raw`^(?:[\s;]*(?:${SED_ADDRESS}(?:, *(?:${SED_ADDRESS}|\+\d+))? *)?!?(?:[pdq]|${SED_SUBSTITUTE}))+[\s;]*$`,
);
const AWK_UNSAFE = /\b(?:system|getline|ENVIRON|PROCINFO|SYMTAB)\b|@\s*[A-Za-z_]/;

/** What follows an expansion that may be empty can start the word. */
const UNSEEN = /^\0*$/;
/** Shells take options after a plus too. */
const HIDDEN_SIGN = /^\0*[-+]/;
/** A glob, a brace or an unset variable may become several words, or none, and shift the ones after it. */
const SHIFTS = /\0[\0*?[{^]/;

/**
 * Only one-letter variables: longer names include the special ones, and some of
 * those run code when set (`RANDOM='a[$(rm x)]'`). A `[` after the name is
 * arithmetic in zsh, which can do the same. zsh also reads `$x:t` as a cut.
 */
const VARIABLE = {
	bash: /\{([A-Za-z])\}|([A-Za-z])(?![\w[])/y,
	zsh: /\{([A-Za-z])\}|([A-Za-z])(?![\w[]|:[A-Za-z&])/y,
};

function refuse() {
	throw new Error("refused");
}

class Parser {
	constructor(text, variables, shell) {
		this.text = text;
		this.at = 0;
		this.variables = variables;
		this.shell = shell;
		this.set = new Set();
	}

	take(pattern) {
		pattern.lastIndex = this.at;
		const match = pattern.exec(this.text);
		if (match) this.at = pattern.lastIndex;
		return match;
	}

	/**
	 * Commands up to `end`, or to the end of the text. What they set may be unset
	 * after them: a substitution is a subshell and a loop may never run. The same
	 * goes for a command joined to another by `&&`, `||` or `|`.
	 */
	list(end, variable) {
		const outer = this.set;
		this.set = new Set(outer).add(variable);
		let joined = false;
		for (;;) {
			this.take(/[ \t\n;]+/y);
			if (end ? this.take(end) : this.at >= this.text.length) break;
			const name = this.command();
			const joiner = this.take(/&&|\|\|?/y)?.[0];
			if (!joined && joiner !== "|") this.set.add(name);
			joined = Boolean(joiner);
		}
		this.set = outer;
	}

	/** Returns the name of the variable that the command sets. */
	command() {
		const loop = this.take(/for[ \t]+([A-Za-z])[ \t]+in\b/y);
		const named = loop ?? this.take(/([A-Za-z])=/y);
		const parts = this.words(Boolean(named));
		if (!named) return this.program(parts, true);
		this.assign(named[1], parts);
		if (!loop) return parts.length > 1 ? refuse() : named[1];
		if (!this.take(/[ \t\n;]+do\b/y)) refuse();
		this.list(/done/y, loop[1]);
		if (this.words().length) refuse();
	}

	/** Words up to the end of a simple command, with the redirections that write nothing. */
	words(assigning) {
		const found = [];
		for (;;) {
			this.take(/[ \t]+/y);
			if (this.at >= this.text.length || /[;\n|)]/.test(this.text[this.at]) || this.text.startsWith("&&", this.at)) return found;
			if (this.take(/(?:[12&]?>[ \t]*\/dev\/null|2>&1)(?![^\s;|&)])/y)) continue;
			if (!assigning && this.take(/<(?!\()[ \t]*/y)) this.word();
			else found.push(this.word(assigning));
		}
	}

	assign(name, values) {
		const known = this.variables.get(name) ?? { sign: false, split: false };
		if (!values.length) known.split = true;
		for (const value of values) {
			known.sign ||= value.sign || HIDDEN_SIGN.test(value.text);
			known.split ||= value.split || UNSEEN.test(value.text) || /[\s*?[]/.test(value.text);
		}
		this.variables.set(name, known);
	}

	/**
	 * `text` is the word without quotes, `sign` means that an expansion may start it
	 * like an option, `split` that a value may become none or several words. Quotes
	 * do not settle `split` for a value kept for later.
	 */
	word(assigning = false) {
		const word = { text: "", sign: false, split: false };
		const start = this.at;
		for (;;) {
			const character = this.text[this.at];
			if (character === undefined || /[\s;|&)<>]/.test(character)) {
				if (this.at > start) return word;
				if (!this.take(/<\(/y)) refuse();
				this.list(/\)/y);
				word.text += "/dev/fd/0";
			} else if (/[(`#]/.test(character)) refuse();
			else if (character === "\\") this.escape(word, /[^]/);
			else if (character === "'") word.text += (this.take(/'([^']*)'/y) ?? refuse())[1];
			else if (character === '"') this.doubleQuoted(word, assigning);
			else if (character === "$") {
				if (/['"]/.test(this.text[this.at + 1] ?? "")) refuse();
				this.expansion(word, true);
			} else {
				if (/[*?[{^]/.test(character)) {
					word.sign ||= UNSEEN.test(word.text);
					word.text += "\0";
				}
				word.text += character;
				this.at += 1;
			}
		}
	}

	escape(word, special) {
		const next = this.text[this.at + 1];
		if (next === undefined || next === "\n") refuse();
		word.text += special.test(next) ? next : `\\${next}`;
		this.at += 2;
	}

	doubleQuoted(word, assigning) {
		this.at += 1;
		while (!this.take(/"/y)) {
			const character = this.text[this.at] ?? refuse();
			if (character === "`") refuse();
			if (character === "\\") this.escape(word, /[$`"\\]/);
			else if (character === "$") this.expansion(word, assigning);
			else {
				word.text += character;
				this.at += 1;
			}
		}
	}

	/**
	 * A `$` before one of these characters starts no expansion, in bash or in zsh.
	 * A variable the command does not set comes from the environment and may hold a
	 * secret, so it is refused. One that it may not have set yet is empty, unless
	 * the environment holds it too.
	 */
	expansion(word, splits) {
		this.at += 1;
		if (this.take(/(?=[\s"'|)\/\\.,:;]|$)/y)) {
			word.text += "$";
			return;
		}
		let value = { sign: true, split: true };
		let unset = false;
		if (this.take(/\(/y)) this.list(/\)/y);
		else {
			const [, braced, bare] = this.take(VARIABLE[this.shell]) ?? refuse();
			const name = braced ?? bare;
			value = this.variables.get(name) ?? refuse();
			unset = !this.set.has(name);
			if (unset && process.env[name]) refuse();
		}
		word.sign ||= value.sign && UNSEEN.test(word.text);
		word.split ||= value.split && splits;
		word.text += unset && splits ? "\0\0" : unset || value.split ? "\0" : "x\0";
	}

	program(parts, allowGitFetch) {
		const [first, ...rest] = parts;
		if (!first || (first.text.includes("/") && !SYSTEM_BIN.test(first.text))) refuse();
		const name = first.text.replace(/^.*\//, "");
		if (name === "rtk") this.rtk(rest, allowGitFetch);
		else if (name === "xargs") this.xargs(rest);
		else if (!READERS.has(name)) {
			const hidden = rest.some(({ text, sign, split }) => sign || split || (HIDDEN_SIGN.test(text) && text.includes("\0")));
			if (hidden || !CHECKS[name]?.(rest.map(({ text }) => text), allowGitFetch)) refuse();
		}
	}

	/**
	 * Its operands come from stdin, so only a program without a harmful option may
	 * take them. An `-I` value that may be empty would take the program's name.
	 */
	xargs(parts) {
		const program = parts.find(({ text }) => !/^-(?:0|r|n\d+|I(?:\0?\{\}|[\w%@]+))$/.test(text));
		if (!READERS.has(program?.text)) refuse();
	}

	rtk(parts, allowGitFetch) {
		const name = parts[0]?.text;
		if (name === "proxy" || name === "bypass") this.program(parts.slice(1), false);
		else if (RTK_FILTERS.has(name)) this.program(parts, allowGitFetch);
		else if (name !== "recall") refuse();
	}
}

function gitReads(args, allowGitFetch) {
	let index = 0;
	while (/^(?:-C|--no-pager|--no-replace-objects)$/.test(args[index])) index += args[index] === "-C" ? 2 : 1;
	const [subcommand, ...rest] = args.slice(index);
	if (args.slice(0, index).some((argument) => SHIFTS.test(argument)) || rest.some((argument) => isUnsafeGitArg(argument, subcommand))) return false;
	if (GIT_READS.has(subcommand)) return true;
	if (subcommand === "fetch") return allowGitFetch && isPlainFetch(rest);
	if (subcommand === "branch") {
		return rest.every((argument, at) => GIT_BRANCH_ARGS.has(argument) || (rest[at - 1] === "--contains" && !argument.startsWith("-")));
	}
	if (subcommand === "remote") return !rest.length || (rest.length === 1 && /^(?:-v|--verbose)$/.test(rest[0])) || /^(?:get-url|show)$/.test(rest[0]);
	if (subcommand === "tag") return !rest.length || /^(?:-l|--list)$/.test(rest[0]);
	return subcommand === "worktree" && rest[0] === "list";
}

/**
 * Configured remote-tracking updates are the read. A destination refspec, a
 * forced refspec, prune, or another option rewrites or deletes refs.
 */
function isPlainFetch(args) {
	const operands = args.filter((argument) => !GIT_FETCH_FLAGS.has(argument));
	return operands.length <= 1 && operands.every((argument) => !/^-|[:\0]/.test(argument));
}

/**
 * In a `git grep` cluster, `-O` takes the rest of the word as a pager command
 * unless an option that takes a value (`-e`, `-f`, `-A`, `-B`, `-C`, `-m`) comes
 * first. `%G` placeholders in a format run the signature verifier.
 */
function isUnsafeGitArg(argument, subcommand) {
	if (/%G/.test(argument)) return true;
	if (subcommand === "grep" && /^-[^-efABCm]*O/.test(argument)) return true;
	const name = /^--([^=]+)/.exec(argument)?.[1];
	return Boolean(name) && GIT_UNSAFE_LONG_OPTIONS.some((option) => option.startsWith(name));
}

function ghReads(args) {
	const command = `${args[0]} ${args[1]}`;
	if (!GH_READS.has(command) && !GH_READS.has(args[0]) && args[0] !== "api") return false;
	if (command === "auth status" && args.some((argument) => /^--show-token(?:=|$)|^-[^-]*t/.test(argument))) return false;
	return !args.some((argument, index) => {
		const attached = /^(?:--jq=|-[^-]*?q)([^]*)/.exec(argument);
		const filter = argument === "--jq" ? args[index + 1] : attached && (attached[1] || args[index + 1]);
		if (READS_ENVIRONMENT.test(filter ?? "")) return true;
		if (argument === "--method" || argument === "-X") return args[index + 1]?.toUpperCase() !== "GET";
		return GH_WRITE_ARG.test(argument);
	});
}

function sedReads(args) {
	const scripts = args.filter((_argument, index) => /^-[nEr]*e$/.test(args[index - 1]));
	if (!scripts.length) scripts.push(args.find((argument) => !argument.startsWith("-")) ?? "");
	return (
		args.every((argument) => !argument.startsWith("-") || /^-[nEr]*e?$/.test(argument)) &&
		scripts.every((script) => !script.includes("\0") && SED_PRINTS.test(script))
	);
}

/** No lexer: after the first `print`, any `>` or lone `|` counts as a redirection. */
function awkReads(args) {
	let at = 0;
	while (/^-[Fv]/.test(args[at])) at += args[at].length > 2 ? 1 : 2;
	const program = args[at] ?? "-";
	return (
		!args.slice(0, at).some((argument) => SHIFTS.test(argument)) &&
		!/^-|\0/.test(program) &&
		!AWK_UNSAFE.test(program) &&
		!/>|(?<!\|)\|(?!\|)/.test(/\bprintf?\b([^]*)/.exec(program)?.[1] ?? "")
	);
}

/** A second operand names the output file, and BSD `uniq` reads no option after the first. */
function uniqReads(args) {
	const first = args.findIndex((argument) => argument === "--" || !/^-./.test(argument));
	const operands = first < 0 ? [] : args.slice(args[first] === "--" ? first + 1 : first);
	return operands.length <= 1 && !args.some((argument) => SHIFTS.test(argument));
}

const versionOnly = (args) => args.length === 1 && args[0] === "--version";
/** `-n` alone: an extra option such as `-i` makes the shell run the script. */
const shellReads = (args) => versionOnly(args) || (args.length === 2 && args[0] === "-n" && /^[^-+]/.test(args[1]));

const CHECKS = {
	__proto__: null,
	awk: awkReads,
	bash: shellReads,
	date: (args) => args.every((argument) => argument.startsWith("+")),
	/** `-l` (`--paginate`) pipes the output through `pr`. */
	diff: (args) => !args.some((argument) => /^-[^-]*l|^--pag/.test(argument)),
	fd: (args) => !args.some((argument) => /^-[^-]*[xX]|^--exec/.test(argument)),
	find: (args) => !args.some((argument) => FIND_ACTIONS.has(argument)),
	gh: ghReads,
	git: gitReads,
	/** `-f` reads the program from a file. */
	jq: (args) => !args.some((argument) => READS_ENVIRONMENT.test(argument) || /^-[^-]*f|^--from-file(?:=|$)/.test(argument)),
	node: versionOnly,
	nodejs: versionOnly,
	rg: (args) => !args.some((argument) => RG_EXEC_OPTION.test(argument)),
	sed: sedReads,
	sh: shellReads,
	sort: (args) => args.every((argument) => !argument.startsWith("-") || SORT_OPTION.test(argument)),
	uniq: uniqReads,
};

/**
 * Passes repeat until none learns more about a variable: a loop hands a value on
 * from one variable to the next. Any error refuses, a stack overflow included.
 * Unless the shell is surely bash, zsh's rules apply.
 */
export function isReadOnlyBashCommand(command, shell = process.env.CLAUDE_CODE_SHELL || process.env.SHELL || "") {
	const variables = new Map();
	try {
		if (command.includes("\0")) refuse();
		let known;
		do {
			known = JSON.stringify([...variables]);
			new Parser(command, variables, /\/bash$/.test(shell) ? "bash" : "zsh").list();
		} while (known !== JSON.stringify([...variables]));
		return true;
	} catch {
		return false;
	}
}
