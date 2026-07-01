import { getPromptVocabularyEntry } from "./promptVocabulary.js"

export function buildWordChunk(key: string, particle: string | null = null, data: any = {}) {
	const baseWord = getPromptVocabularyEntry(key)

	return {
		kanji: baseWord.kanji,
		kana: baseWord.kana,
		...data,
		...(particle ? { particle } : {}),
	}
}

export function buildConjugatedWordChunk(key: string, particle: string | null, form: any) {
	return buildWordChunk(key, particle, { conjugation: form })
}
