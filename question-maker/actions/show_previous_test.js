import { historyDB } from "../src/database.js";

export async function showPreviousTest() {
    const pendingIds = historyDB.data.lastTestQuestionIDs;

    console.log("Pending test IDs:")
    console.log(pendingIds.map(id => `- ${id}`).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).join('\n'))
}
