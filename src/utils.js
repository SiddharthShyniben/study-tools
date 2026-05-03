import { questionDB, historyDB } from './database.js';

export const DIFFICULTIES = {
    EASY: 0,
    INTERMEDIATE: 1,
    HARD: 2
};

export const titleCase = str => str.replace(/\w\S*/g, txt => txt.charAt(0).toUpperCase() + txt.substr(1).toLowerCase());
export const difficulty = x => DIFFICULTIES[x.toUpperCase()]

export function getMappedChapters(realChapterName, books) {
    return questionDB.data.books
        .filter(book => books.length == 0 || books.includes(book.name))
        .flatMap(book =>
            book.chapters
                .filter(chapter => chapter.type === 'mappedChapter' && chapter.mappedTo === realChapterName)
                .map(chapter => ({
                    book: book.name,
                    chapter: chapter.name,
                    questions: chapter.questions
                }))
        );
}

export function shuffleArray(array) {
    for (let i = array.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [array[i], array[j]] = [array[j], array[i]];
    }
    return array;
}

export async function commitPreviousTest(wrongIds = []) {
    const ids = historyDB.data.lastTestQuestionIDs;
    const booksMap = {};

    for (const id of ids) {
        // eslint-disable-next-line no-unused-vars
        const [bookName, chapterName, _, questionNum] = id.split("::");

        if (!booksMap[bookName]) {
            booksMap[bookName] = [];
        }

        booksMap[bookName].push({
            id,
            chapter: chapterName,
            number: questionNum,
            status: wrongIds.includes(id) ? "failed" : "passed",
            lastDate: new Date().toISOString()
        });
    }

    for (const [bookName, questions] of Object.entries(booksMap)) {
        let book = historyDB.data.books.find(b => b.name === bookName);
        if (!book) {
            book = { name: bookName, questions: [] };
            historyDB.data.books.push(book);
        }

        for (const question of questions) {
            const existingQuestion = book.questions.find(q => q.id === question.id);
            if (existingQuestion) {
                existingQuestion.lastDate = question.lastDate;
                existingQuestion.status = question.status;
                continue;
            }
            book.questions.push(question);
        }
    }

    historyDB.data.lastTestQuestionIDs = [];
    return historyDB.write();
}

export function bookMatchesCategory(book, category) {
    if ([undefined, "both"].includes(book.availability)) return true;

    if (category === "All books") return true;
    if (category === "Physical books only") return book.availability === "physical";
    if (category === "Digital books only") return book.availability === "digital";

    return false;
}