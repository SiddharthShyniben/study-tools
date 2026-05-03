import { questionDB } from "./database.js";
import { titleCase } from "./utils.js";

export function getMetadataString(questionIDs, timeAlloted = questionIDs.length * 2) {
    const map = new Map();

    for (const id of questionIDs) {
        const mapID = getQuestionMetadata(id).join(" - ");
        map.set(mapID, (map.get(mapID) ?? 0) + 1)
    }

    const sumQuestions = map.values().reduce((a, b) => a + b, 0)
    const output = []

    for (const [key, value] of map.entries()) {
        output.push(
            `${key} - ${value} questions, alloted ${(value / sumQuestions) * timeAlloted} minutes`
        )
    }

    return output.join('\n')
}

export function getQuestionMetadata(id) {
    const [bookName, chapterName, questionType] = id.split("::");

    const bookData = questionDB.data.books.find(book => book.name == bookName);
    const chapterData = bookData.chapters.find(chapter => chapter.name == chapterName);

    if (!chapterData) {
        console.error({ id, bookName, chapterName, bookData });
        throw new Error(`Chapter not found for ID: ${id}`);
    }

    const question = chapterData.questions[questionType];

    const difficulty = titleCase(question.split(' ')[0])
    const mainChapterName = chapterData.mappedTo;

    return [mainChapterName, difficulty];
}