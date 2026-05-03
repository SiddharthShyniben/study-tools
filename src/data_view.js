import chalk from "chalk";
import { questionDB, historyDB } from "./database.js";
import { parseQuestionRange } from "./parser.js";

export function listChapterDetails(subjects = [], books = []) {
    const mainChapters = questionDB.data.realChapters
        .filter(ch => !subjects.length || subjects.includes(ch.subject))
        .map(ch => ({ ...ch }));

    const chapterIndex = new Map(mainChapters.map(ch => [ch.name, ch]));

    for (const book of questionDB.data.books) {
        if (subjects.length && !subjects.includes(book.subject)) continue;
        if (books.length && !books.includes(book.name)) continue;

        for (const chapter of book.chapters) {
            if (chapter.type !== 'mappedChapter') {
                console.warn(chalk.yellow(`Chapter "${chapter.name}" in book "${book.name}" is not a mapped chapter. It will be ignored in the chapter listing.`));
                continue;
            }
            const mainChapter = chapterIndex.get(chapter.mappedTo);
            if (!mainChapter) {
                console.warn(chalk.yellow(`Mapped chapter "${chapter.name}" in book "${book.name}" does not have a corresponding real chapter "${chapter.mappedTo}".`));
                continue;
            }
            (mainChapter.maps ??= []).push({ book: book.name, chapter: chapter.name, questions: chapter.questions });
        }
    }

    return mainChapters;
}

function countChapterQuestions(bookData, chapterName) {
    const chapter = bookData.chapters.find(c => c.name === chapterName);
    if (!chapter) return { total: 0, completed: 0, remaining: 0 };

    const total = Object.values(chapter.questions).reduce((sum, range) => {
        return sum + parseQuestionRange(range.split(' ').slice(1).join(' ')).length;
    }, 0);

    const prefix = `${bookData.name}::${chapterName}::`;
    const history = historyDB.data.books.find(b => b.name === bookData.name)?.questions.filter(q => q.id.startsWith(prefix)) ?? [];
    const completed = history.filter(q => q.status === 'passed').length;

    return { total, completed, remaining: total - completed };
}

export function countQuestions(bookName, chapterName) {
    const bookData = questionDB.data.books.find(b => b.name === bookName);
    if (!bookData) return { total: 0, completed: 0, remaining: 0 };

    const chapters = chapterName ? [chapterName] : bookData.chapters.map(c => c.name);

    return chapters.reduce((acc, name) => {
        const { total, completed, remaining } = countChapterQuestions(bookData, name);
        return { total: acc.total + total, completed: acc.completed + completed, remaining: acc.remaining + remaining };
    }, { total: 0, completed: 0, remaining: 0 });
}