#!/usr/bin/env node
import { getMainMenu, select } from "./src/menus.js";

import { listChapters } from "./actions/list_chapters.js";
import { generateQuestions } from "./actions/generate_questions.js";
import { generateErrorTest } from "./actions/generate_error_test.js";
import { commitPreviousTest } from "./actions/commit_previous_test.js";
import { deletePreviousTest } from "./actions/delete_previous_test.js";
import { showPreviousTest } from "./actions/show_previous_test.js";
import { viewStatistics } from "./actions/view_statistics.js";

while (true) {
    const action = await select("What would you like to do?", getMainMenu());
    const actions = {
        listChapters,
        generateQuestions,
        generateErrorTest,
        commitPreviousTest,
        deletePreviousTest,
        showPreviousTest,
        viewStatistics,
    }

    if (actions[action]) {
        await actions[action]();
        continue;
    } else if (action === "exit") {
        console.log("Exiting...");
        process.exit(0);
    } else {
        console.log("Unknown action. Exiting...");
        process.exit(1);
    }
}
