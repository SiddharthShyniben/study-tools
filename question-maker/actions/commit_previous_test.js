import chalk from "chalk";

import { historyDB } from "../src/database.js";
import { commitPreviousTest as persistCommit } from "../src/utils.js";
import { getMetadataString } from "../src/notion.js";
import { multiselect, number } from "../src/menus.js";

export async function commitPreviousTest() {
    const pendingIds = historyDB.data.lastTestQuestionIDs.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

    const timeAlloted = await number("How much time did you allot for this test?")
    const wrongQuestions = await multiselect("Which of these questions did you get wrong?", pendingIds);

    if (wrongQuestions !== undefined) {
        await persistCommit(wrongQuestions);
        console.log(chalk.green(`Previous test committed. ${wrongQuestions.length} marked as incorrect.`));
    }

    console.log("\n\n=== Notion Data Entry ===")

    console.log("\nQuestion you got wrong:", wrongQuestions.join(", "))
    console.log("Notion session string:")
    console.log(getMetadataString(pendingIds, timeAlloted))
}