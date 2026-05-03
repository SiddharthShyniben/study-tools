import chalk from "chalk";

import { countQuestions, listChapterDetails } from "../src/data_view.js";
import { multiselect } from "../src/menus.js";

export async function listChapters() {
    const subjects = await multiselect("Select subjects to list chapters for:", ["Mathematics", "Physics", "Chemistry"], {min: 1});
    const chapters = listChapterDetails(subjects);

    for (const chapter of chapters) {
        const output = [];
        let sum = 0;

        if (chapter.maps) {
            for (const map of chapter.maps) {
                output.push(`   ${chalk.green(map.book)} - ${map.chapter} (${countQuestions(map.book, map.chapter).total} questions)`);
                sum += countQuestions(map.book, map.chapter).total
            }
            output.push('');
        }

        output.unshift(chalk.cyan.bold(`${chapter.name} (${sum})`));
        console.log(output.join("\n"));
    }
}