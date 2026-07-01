import type { SentenceChunk } from "../../../types/game.js"

export function scrambleSentenceChunks(sentenceChunks: SentenceChunk[]): SentenceChunk[] {
	// Keep scrambling deterministic so tests can assert exact prompts for each sentence size.
	const indexesByLength: Record<number, number[]> = {
		3: [1, 2, 0],
		4: [1, 3, 0, 2],
		5: [1, 3, 4, 0, 2],
		6: [1, 2, 5, 0, 3, 4],
	}
	const indexes =
		indexesByLength[sentenceChunks.length] ||
		sentenceChunks.map((_, index: number) => (index + 1) % sentenceChunks.length)

	return indexes.map((index) => ({ ...sentenceChunks[index] }))
}
