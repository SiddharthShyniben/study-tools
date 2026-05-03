import chalk from "chalk";

import { multiselect, number, select, confirm } from "../src/menus.js";
import { listChapterDetails } from "../src/data_view.js";
import { generate } from "../src/generate.js";
import { historyDB, questionDB } from "../src/database.js";
import { presets } from "../src/presets.js";
import { bookMatchesCategory, DIFFICULTIES } from "../src/utils.js";

export async function generateQuestions() {
    if (historyDB.data.lastTestQuestionIDs.length > 0) {
        console.log(chalk.yellow("There is a previous test history uncommitted."));
        const shouldContinue = await confirm("Do you want to continue generating questions? This will not affect your previous test history.");
        if (!shouldContinue) return;
    }

    const generateSubjects = await multiselect("Select subjects to generate questions for:", ["Mathematics", "Physics", "Chemistry"], { min: 1 });
    const shouldSelectBooks = await confirm("Do you want to select specific books for question generation?");
    const bookCategory = await select("Select book category:", ["All books", "Physical books only", "Digital books only"]);

    const booksByCategory = questionDB.data.books.filter(book => bookMatchesCategory(book, bookCategory));

    const book = shouldSelectBooks
        ? await multiselect(
            "Select books: ",
            booksByCategory.filter(book => generateSubjects.includes(book.subject)).map(book => book.name),
            { min: 1 }
        ) : booksByCategory.map(book => book.name);
        
    const chapterType = await select("Select chapter type:", ["Main chapter", "Mapped chapter"])

    const chosenChapters = [];
    for (const subject of generateSubjects) {
        let chapters = listChapterDetails([subject], book);

        if (chapterType === "Main chapter") {
            chapters = chapters.map(ch => ch.name);
        } else {
            chapters = chapters.flatMap(ch => ch.maps ? ch.maps.map(m => m.chapter) : []);
        }

        const selectedChapters = await multiselect(`Select chapters for ${subject}:`, chapters, {min: 1})
        chosenChapters.push(...selectedChapters);
    }

    const preset = await select("Select a preset:", ["None", ...Object.keys(presets)])

    let questions;
    if (preset == "None") {
        const questionCount = await number("Enter number of questions to generate:", { initial: 10, min: 1 })
        const difficulty = await select("Choose a difficulty:", Object.keys(DIFFICULTIES))
        questions = await generate(chosenChapters, difficulty, questionCount, book);
    } else {
        questions = await presets[preset](chosenChapters, book);
    }

    questions.sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));

    if (!questions.length) {
        console.log(chalk.red.bold("No questions found matching the criteria!"))
        return;
    }

    console.log(chalk.yellow.bold("\nGenerated Questions:"));
    for (const q of questions) {
        console.log(`- ${q.id} ${q.inHistory ? chalk.red("(In History - Status: " + q.status + ")") : ""}`);
    }
}