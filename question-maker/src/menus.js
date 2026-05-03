import prompts from "prompts";

import { historyDB } from "./database.js";

if (process.stdin.isTTY) {
    process.stdin.on('keypress', (str, key) => {
        if (key) {
            if (key.sequence === 'w') process.stdin.emit('keypress', str, { name: 'up', ctrl: false, meta: false, shift: false, sequence: '\u001b[A' });
            if (key.sequence === 's') process.stdin.emit('keypress', str, { name: 'down', ctrl: false, meta: false, shift: false, sequence: '\u001b[B' });
            if (key.sequence === 'a') process.stdin.emit('keypress', str, { name: 'left', ctrl: false, meta: false, shift: false, sequence: '\u001b[D' });
            if (key.sequence === 'd') process.stdin.emit('keypress', str, { name: 'right', ctrl: false, meta: false, shift: false, sequence: '\u001b[C' });
        }
    });
}

export const getMainMenu = () => {
    const menu = [
        { title: "List all chapters", value: "listChapters" },
        { title: "Generate test", value: "generateQuestions" },
        { title: "Generate error test", value: "generateErrorTest" },
        { title: "Statistics", value: "viewStatistics" },
        { title: "Exit", value: "exit" }
    ];

    if (historyDB.data.lastTestQuestionIDs.length > 0) {
        menu.splice(
            3,
            0,
            { title: "Commit previous test", value: "commitPreviousTest" },
            { title: "Delete previous test", value: "deletePreviousTest" },
            { title: "Show previous test IDs", value: "showPreviousTest" },
        );
    }

    return menu;
};

const globalOpts = {
    onCancel: () => {
        console.log('Exiting program...');
        process.exit(0);
    }
}

export const confirm = async (message) => (await prompts({
    type: "confirm",
    name: "confirmed",
    message,
    initial: false
}, globalOpts)).confirmed;

export const number = async (message, opts) => (await prompts({
    type: "number",
    name: "value",
    message,
    ...opts
}, globalOpts)).value;

export const select = async (message, choices, opts) => (await prompts({
    type: "select",
    name: "value",
    message,
    choices: choices.map(choice => choice.title ? choice : ({ title: choice, value: choice })),
    ...opts
}, globalOpts)).value;

export const multiselect = async (message, choices, opts) => (await prompts({
    type: "multiselect",
    name: "values",
    message,
    choices: choices.map(choice => choice.title ? choice : ({ title: choice, value: choice })),
    ...opts
}, globalOpts)).values;