#!/usr/bin/env node
import { incident, readInput } from "./factory/input.mjs";
import { scenarios } from "./factory/scenarios.mjs";

const usage = "node agent-evals/factory.mjs < case.json\nPrepare the synthetic task and control without starting an agent.";
const args = process.argv.slice(2);
if (args.includes("--help") || args.includes("-h")) {
	console.log(usage);
} else if (args.length) {
	console.error(usage);
	process.exitCode = 2;
} else {
	try {
		const { metric } = incident(readInput(null, "factory case"));
		const { task, control } = scenarios(metric);
		console.log(JSON.stringify({ prepared: true, task: task.prompt, control: control.prompt }));
	} catch (error) {
		console.error(error.message);
		process.exitCode = 1;
	}
}
