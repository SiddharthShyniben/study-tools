import { historyDB } from "./src/database.js";

// Output average questions per day and related stats
async function countData() {
    const questions = historyDB
        .data.books.flatMap(book => book.questions)
        .map(({lastDate, chapter, status}) => ({ lastDate: new Date(lastDate), chapter, status }));

    const totalQuestions = questions.length;
    const completedQuestions = questions.filter(q => q.status === 'passed').length;
    const pendingQuestions = totalQuestions - completedQuestions;

    const dates = new Map();
    questions.forEach(({ lastDate }) => {
        const dateKey = lastDate.toISOString().split('T')[0];
        if (!dates.has(dateKey)) {
            dates.set(dateKey, 0);
        }
        dates.set(dateKey, dates.get(dateKey) + 1);
    });

    const totalDays = dates.size;
    const averagePerDay = totalDays > 0 ? (totalQuestions / totalDays).toFixed(2) : 0;

    console.log(`Total questions: ${totalQuestions}`);
    console.log(`Completed questions: ${completedQuestions}`);
    console.log(`Pending questions: ${pendingQuestions}`);
    console.log(`Total days with activity: ${totalDays}`);
    console.log(`Average questions per day: ${averagePerDay}`);
}

countData();