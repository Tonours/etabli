#!/usr/bin/env node
import { configuration, incident, readInput } from "./factory/input.mjs";
import { ownerRecord } from "./factory/report.mjs";
import { checkSuite, execute } from "./factory/runner.mjs";
import { scenarios } from "./factory/scenarios.mjs";

const usage = `node agent-evals/factory.mjs [--config FILE [--claude OFFLINE-CLIENT]] < case.json
Prepare the synthetic task and control. Only --config starts trials. An explicit client runs offline.`;

function options(args) {
	const paths = {};
	for (let i = 0; i < args.length; i += 2) {
		const flag = args[i], path = args[i + 1];
		if (!["--config", "--claude"].includes(flag) || paths[flag] || !path || path.startsWith("-")) return null;
		paths[flag] = path;
	}
	if (paths["--claude"] && !paths["--config"]) return null;
	return paths;
}

const args = process.argv.slice(2);
const paths = options(args);
if (args.includes("--help") || args.includes("-h")) {
	console.log(usage);
} else if (!paths) {
	console.error(usage);
	process.exitCode = 2;
} else {
	try {
		const data = incident(readInput(null, "factory case"));
		if (paths["--config"]) {
			const config = configuration(readInput(paths["--config"], "experiment config"), data);
			const report = execute(data, config, paths["--claude"]);
			console.log(JSON.stringify(ownerRecord(data, report)));
		} else {
			checkSuite(data);
			const { task, control } = scenarios(data.metric);
			console.log(JSON.stringify({ prepared: true, task: task.prompt, control: control.prompt }));
		}
	} catch (error) {
		console.error(error.message);
		process.exitCode = 1;
	}
}
