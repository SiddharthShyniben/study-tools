import chalk from "chalk";

import { historyDB } from "../src/database.js";
import { confirm } from "../src/menus.js";

export async function deletePreviousTest() {
    const shouldDelete = await confirm("Are you sure you want to delete the previous test history? This cannot be undone.");

    if (shouldDelete) {
        historyDB.data.lastTestQuestionIDs = [];
        await historyDB.write();

        console.log(chalk.green("Previous test history deleted."));
    } else {
        console.log(chalk.yellow("Previous test history not deleted."));
    }
}