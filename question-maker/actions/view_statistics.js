import chalk from "chalk";

import { countQuestions, listChapterDetails } from "../src/data_view.js";
import { historyDB, questionDB } from "../src/database.js";

export async function viewStatistics() {
    console.log(chalk.blue.bold("Statistics:"));
    const counts = { total: 0, physics: 0, chemistry: 0, mathematics: 0, attempted: 0, passed: 0 };

    for (const chapter of listChapterDetails()) {
        for (const map of chapter.maps || []) {
            const questionData = countQuestions(map.book, map.chapter);
            counts.total += questionData.total;

            if (chapter.subject === "Physics") counts.physics += questionData.total;
            else if (chapter.subject === "Chemistry") counts.chemistry += questionData.total;
            else if (chapter.subject === "Mathematics") counts.mathematics += questionData.total;
        }
    }

    for (const book of historyDB.data.books) {
        for (const q of book.questions) {
            counts.attempted++;
            if (q.status === 'passed') counts.passed++;
        }
    }

    const accuracy = counts.attempted > 0 ? ((counts.passed / counts.attempted) * 100).toFixed(2) : "0.00";

    console.log(`- Total Bank: ${counts.total} (Phy: ${counts.physics}, Chem: ${counts.chemistry}, Math: ${counts.mathematics})`);
    console.log(`- Attempted Questions: ${counts.attempted}`);
    console.log(`- Overall Accuracy: ${accuracy}%`);

    console.log("\n === Books List ===");
    let lastSubject = null;

    for (const book of questionDB.data.books) {
        const coloredSubject = book.subject === "Physics" ? chalk.blue(book.subject) :
            book.subject === "Chemistry" ? chalk.green(book.subject) :
                chalk.yellow(book.subject);

        const questionCount = countQuestions(book.name)

        if (book.subject !== lastSubject) console.log()
        lastSubject = book.subject;
        console.log(chalk.cyan.bold(`- ${book.name} (${coloredSubject}) - ${questionCount.total}`));
    }
}