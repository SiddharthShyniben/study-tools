import { questionDB, historyDB } from "./database.js";
import { getMappedChapters, shuffleArray, difficulty as getDifficulty, bookMatchesCategory } from "./utils.js";
import { parseQuestionRange } from "./parser.js";

const ENABLE_LOGGING = false;

function log(...args) {
    if (ENABLE_LOGGING) console.log("[Generator Debug]:", ...args);
}

function collectChapters(chapters, books) {
    const result = [];
    const allowedBookNames = books.map(b => typeof b === 'string' ? b : b.name);
    
    log(`Starting collection for ${chapters.length} chapters. Allowed books:`, allowedBookNames.length ? allowedBookNames : "All");

    for (const chapterName of chapters) {
        const real = questionDB.data.realChapters.find(rc => rc.name === chapterName);
        const subject = real ? real.subject : "Unassigned";
        
        let mapped = getMappedChapters(chapterName, allowedBookNames);

        if (allowedBookNames.length > 0) {
            const countBefore = mapped.length;
            mapped = mapped.filter(m => allowedBookNames.includes(m.book));
            if (countBefore !== mapped.length) {
                log(`Filtered ${countBefore - mapped.length} mappings for ${chapterName} (not in selected book list).`);
            }
        }

        if (mapped.length) {
            result.push(...mapped.map(m => ({ ...m, subject })));
        } else {
            for (const book of questionDB.data.books) {
                if (allowedBookNames.length && !allowedBookNames.includes(book.name)) continue;
                const matched = book.chapters.find(mc => mc.name === chapterName);
                if (matched) result.push({ 
                    book: book.name, 
                    chapter: matched.name, 
                    questions: matched.questions,
                    subject: book.category 
                });
            }
        }
    }
    return result;
}

function buildSubjectHierarchy(chapters) {
    const hierarchy = {};

    for (const chap of chapters) {
        const sub = chap.subject;
        if (!hierarchy[sub]) hierarchy[sub] = {};
        
        const chapKey = `${chap.book}::${chap.chapter}`;
        if (!hierarchy[sub][chapKey]) hierarchy[sub][chapKey] = {};

        const bookHistory = historyDB.data.books.find(b => b.name === chap.book);

        for (const [poolKey, range] of Object.entries(chap.questions)) {
            const [diffKey, numbers] = range.split(' ');

            if (!hierarchy[sub][chapKey][diffKey]) {
                hierarchy[sub][chapKey][diffKey] = { newQ: [], oldQ: [] };
            }

            for (const qNum of parseQuestionRange(numbers)) {
                const id = `${chapKey}::${poolKey}::${qNum}`;
                if (historyDB.data.lastTestQuestionIDs.includes(id)) continue;

                const historyEntry = bookHistory?.questions.find(q => q.id === id);
                const entry = { id, inHistory: !!historyEntry, status: historyEntry?.status ?? null, difficulty: diffKey };

                if (historyEntry) hierarchy[sub][chapKey][diffKey].oldQ.push(entry);
                else hierarchy[sub][chapKey][diffKey].newQ.push(entry);
            }
        }
    }
    return hierarchy;
}

export async function generate(chapters, arg2 = 'INTERMEDIATE', arg3 = 10, arg4 = []) {
    let isLegacy = false;
    let difficultyMap = {};
    let targetDifficulty = null;
    let totalCount = 0;
    let books = [];

    if (typeof arg2 === 'string') {
        isLegacy = true;
        targetDifficulty = arg2;
        totalCount = typeof arg3 === 'number' ? arg3 : 10;
        books = Array.isArray(arg4) ? arg4 : (Array.isArray(arg3) ? arg3 : []);
    } else if (typeof arg2 === 'object' && arg2 !== null) {
        difficultyMap = arg2;
        totalCount = Object.values(difficultyMap).reduce((acc, val) => acc + val, 0);
        books = Array.isArray(arg3) ? arg3 : [];
    }

    const collected = collectChapters(chapters, books);
    const hierarchy = buildSubjectHierarchy(collected);
    
    const selected = [];
    const subjectKeys = shuffleArray(Object.keys(hierarchy));
    
    const maxPerSubject = subjectKeys.length > 0 ? Math.ceil(totalCount / subjectKeys.length) : 0;
    const subjectCounts = {};
    const chapterPointers = {};
    const subjectChapterMap = {};

    subjectKeys.forEach(s => {
        subjectCounts[s] = 0;
        chapterPointers[s] = 0;
        subjectChapterMap[s] = shuffleArray(Object.keys(hierarchy[s]));
    });

    log("Hierarchy built. Global parity limit per subject:", maxPerSubject);
    subjectKeys.forEach(s => {
        const subPools = Object.values(hierarchy[s]);
        let newQ = 0, oldQ = 0;
        subPools.forEach(chap => {
            Object.values(chap).forEach(diffObj => {
                newQ += diffObj.newQ.length;
                oldQ += diffObj.oldQ.length;
            });
        });
        log(` - ${s}: ${newQ} new, ${oldQ} old across ${subPools.length} chapters.`);
    });

    function runPass(diffKeys, poolTypes, neededCount) {
        let pickedInPass = 0;
        let poolAvailable = true;

        while (poolAvailable && pickedInPass < neededCount && selected.length < totalCount) {
            poolAvailable = false;
            
            for (const subKey of subjectKeys) {
                if (pickedInPass >= neededCount || selected.length >= totalCount) break;
                if (subjectCounts[subKey] >= maxPerSubject) continue;

                const chapKeys = subjectChapterMap[subKey];
                const numChaps = chapKeys.length;
                if (numChaps === 0) continue;

                for (let i = 0; i < numChaps; i++) {
                    const currentIdx = (chapterPointers[subKey] + i) % numChaps;
                    const chapKey = chapKeys[currentIdx];

                    let found = false;
                    for (const dKey of diffKeys) {
                        for (const pType of poolTypes) {
                            const pool = hierarchy[subKey]?.[chapKey]?.[dKey]?.[pType];
                            if (pool && pool.length > 0) {
                                const picked = pool.shift();
                                selected.push(picked);
                                subjectCounts[subKey]++;
                                chapterPointers[subKey] = (currentIdx + 1) % numChaps;
                                pickedInPass++;
                                poolAvailable = true;
                                found = true;
                                log(`[Pick] Diff: ${dKey} | Pool: ${pType} | Subject: ${subKey} | ID: ${picked.id}`);
                                break;
                            }
                        }
                        if (found) break;
                    }
                    if (found) break;
                }
            }
        }
        return pickedInPass;
    }

    const allPresentDiffs = new Set();
    Object.values(hierarchy).forEach(sub =>
        Object.values(sub).forEach(chap =>
            Object.keys(chap).forEach(d => allPresentDiffs.add(d))
        )
    );
    
    const sortedDiffsDesc = Array.from(allPresentDiffs).sort((a, b) => getDifficulty(b) - getDifficulty(a));

    if (isLegacy) {
        let filled = 0;
        filled += runPass([targetDifficulty], ['newQ'], totalCount - filled);

        const lowerKeys = sortedDiffsDesc.filter(k => getDifficulty(k) < getDifficulty(targetDifficulty));
        
        if (filled < totalCount) filled += runPass(lowerKeys, ['newQ', 'oldQ'], totalCount - filled);
        if (filled < totalCount) runPass([targetDifficulty], ['oldQ'], totalCount - filled);
    } else {
        for (const [diffKey, targetDiffCount] of Object.entries(difficultyMap)) {
            if (targetDiffCount <= 0) continue;
            let filled = 0;
            
            const diffLadder = [diffKey, ...sortedDiffsDesc.filter(d => getDifficulty(d) < getDifficulty(diffKey))];
            
            filled += runPass(diffLadder, ['newQ'], targetDiffCount - filled);
            
            if (filled < targetDiffCount) {
                filled += runPass(diffLadder, ['oldQ'], targetDiffCount - filled);
            }
            
            if (filled < targetDiffCount) {
                log(`[Warning]: Shortfall for ${diffKey} even after cascading. Found ${filled}/${targetDiffCount}.`);
            }
        }
    }

    if (selected.length < totalCount) {
        console.warn(`[Warning]: Test truncated. Found only ${selected.length}/${totalCount} questions matching strict parity constraints.`);
    }

    historyDB.data.lastTestQuestionIDs = selected.map(q => q.id);
    await historyDB.write();
    return selected;
}

export async function generateErrorTest(questionCount = 10, bookCategory = "All books") {
    log(`Generating error test for category: ${bookCategory}`);
    const allFailed = historyDB.data.books
        .filter(book => bookMatchesCategory(book, bookCategory))
        .flatMap(book => book.questions.filter(q => q.status === 'failed'))
        .map(q => ({ id: q.id, inHistory: true, status: 'failed' }));

    const selected = shuffleArray(allFailed).slice(0, questionCount);
    
    if (selected.length < questionCount) {
        throw new Error(`Insufficient error log data: ${selected.length}/${questionCount} available.`);
    }

    historyDB.data.lastTestQuestionIDs = selected.map(q => q.id);
    await historyDB.write();
    return selected;
}