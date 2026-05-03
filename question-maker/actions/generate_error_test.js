import chalk from "chalk";

import { generateErrorTest as genErrorTest } from "../src/generate.js";
import { number, select } from "../src/menus.js";

export async function generateErrorTest() {
    const questionCount = await number("Enter number of questions to generate:", {initial: 10, min: 1})
    const bookCategory = await select("Select book category:", ["All books", "Physical books only", "Digital books only"]);
    const questions = await genErrorTest(questionCount, bookCategory);

    questions.sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));

    if (questions.length === 0) {
        console.log(chalk.green("No failed questions found! Great job."));
        return;
    }

    console.log(chalk.red.bold("\nGenerated Error Test:"));
    for (const q of questions) console.log(`- ${q.id}`);
}