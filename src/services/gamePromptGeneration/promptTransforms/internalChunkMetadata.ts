import type { SentenceChunk } from "../../../types/game.js"

export function removeInternalChunkMetadata(sentenceChunks: SentenceChunk[]): SentenceChunk[] {
	return sentenceChunks.map(({ key, role, ...wordData }) => ({ ...wordData }))
}
