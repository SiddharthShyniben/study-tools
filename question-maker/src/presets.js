import { generate } from "./generate.js";

export const presets = {
    "Concept Builders": async (chosenChapters, book) => generate(chosenChapters, {EASY: 10, INTERMEDIATE: 5}, book),
    "Isolation Sprint": async (chosenChapters, book) => generate(chosenChapters, {EASY: 5, INTERMEDIATE: 15, HARD: 5}, book),
    "Interleaving Sprint": async (chosenChapters, book) => generate(chosenChapters, {EASY: 5, INTERMEDIATE: 10, HARD: 5}, book),
}