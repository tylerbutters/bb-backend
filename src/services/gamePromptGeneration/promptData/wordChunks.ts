import { getPromptVocabularyEntry } from "./promptVocabulary.js"
import type { ConjugationStep, SentenceChunk } from "../../../types/game.js"

export function buildWordChunk(
	key: string,
	particle: string | null = null,
	data: Partial<SentenceChunk> = {},
): SentenceChunk {
	const baseWord = getPromptVocabularyEntry(key)

	return {
		kanji: baseWord.kanji,
		kana: baseWord.kana,
		...data,
		...(particle ? { particle } : {}),
	}
}

export function buildConjugatedWordChunk(
	key: string,
	particle: string | null,
	form: ConjugationStep[],
): SentenceChunk {
	return buildWordChunk(key, particle, { conjugation: form })
}
