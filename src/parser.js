export function romanToInt(s) {
    const map = { i: 1, v: 5, x: 10, l: 50, c: 100 };
    let result = 0;
    for (let i = 0; i < s.length; i++) {
        if (i > 0 && map[s[i]] > map[s[i - 1]]) {
            result += map[s[i]] - 2 * map[s[i - 1]];
        } else {
            result += map[s[i]];
        }
    }
    return result;
}

export function intToRoman(num) {
    const map = { c: 100, xc: 90, l: 50, xl: 40, x: 10, ix: 9, v: 5, iv: 4, i: 1 };
    let result = '';
    for (const key in map) {
        while (num >= map[key]) {
            result += key;
            num -= map[key];
        }
    }
    return result;
}

export function parseQuestionRange(rangeString) {
    const questions = [];
    const parts = rangeString.split(',').map(part => part.trim());

    for (const part of parts) {
        const rangeMatch = part.match(/^(\d+)-(\d+)$/);
        const suffixMatch = part.match(/^(\d+)\(([a-z]+)-([a-z]+)\)$/);
        const singleMatch = part.match(/^(\d+)$/);

        if (rangeMatch) {
            const start = parseInt(rangeMatch[1], 10);
            const end = parseInt(rangeMatch[2], 10);
            for (let i = start; i <= end; i++) {
                questions.push(`${i}`);
            }
        } else if (suffixMatch) {
            const num = suffixMatch[1];
            const startStr = suffixMatch[2];
            const endStr = suffixMatch[3];

            const isRoman = startStr == "i"; // /^[ivxlc]+$/.test(startStr) && /^[ivxlc]+$/.test(endStr);

            if (isRoman) {
                const startVal = romanToInt(startStr);
                const endVal = romanToInt(endStr);
                for (let c = startVal; c <= endVal; c++) {
                    questions.push(`${num}${intToRoman(c)}`);
                }
            } else {
                const startVal = startStr.charCodeAt(0);
                const endVal = endStr.charCodeAt(0);
                for (let c = startVal; c <= endVal; c++) {
                    questions.push(`${num}${String.fromCharCode(c)}`);
                }
            }
        } else if (singleMatch) {
            questions.push(`${singleMatch[1]}`);
        }
    }
    return questions;
}