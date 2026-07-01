import { EASY_SENTENCE_FRAMES } from "./easySentenceFrames.js"
import { createFrameContext, formatEnglishPrompt, pick } from "./frameHelpers.js"
import { HARD_SENTENCE_FRAMES } from "./hardSentenceFrames.js"
import { MEDIUM_SENTENCE_FRAMES } from "./mediumSentenceFrames.js"
import type {
	GameDifficulty,
	GeneratedSentence,
	RandomNumberGenerator,
	SentenceChunk,
} from "../../../types/game.js"
import type { FrameContext } from "./frameHelpers.js"

// Each frame file checks its own part shape. The registry has to erase those shapes
// because one difficulty can contain many unrelated sentence templates.
type SentenceFrameParts = any

interface SentenceFrame {
	id: string
	pickParts(frameContext: FrameContext): SentenceFrameParts
	pickConjugationParts?(frameContext: FrameContext): SentenceFrameParts
	buildEnglish(sentenceParts: SentenceFrameParts): string
	buildJapanese(sentenceParts: SentenceFrameParts): SentenceChunk[]
}

const SENTENCE_FRAMES_BY_DIFFICULTY: Record<GameDifficulty, SentenceFrame[]> = {
	easy: EASY_SENTENCE_FRAMES,
	medium: MEDIUM_SENTENCE_FRAMES,
	hard: HARD_SENTENCE_FRAMES,
}

// Each sentence frame has three responsibilities:
// pick vocabulary/grammar parts, build the English prompt, and build Japanese chunks.
export function generateSentenceFromFrame({
	difficulty = "easy",
	randomNumber = Math.random,
}: {
	difficulty?: GameDifficulty
	randomNumber?: RandomNumberGenerator
} = {}): GeneratedSentence {
	return generateSentenceFromMatchingFrame({ difficulty, randomNumber })
}

export function generateSentenceWithConjugationFromFrame({
	difficulty = "easy",
	randomNumber = Math.random,
}: {
	difficulty?: GameDifficulty
	randomNumber?: RandomNumberGenerator
} = {}): GeneratedSentence {
	return generateSentenceFromMatchingFrame({
		difficulty,
		randomNumber,
		requireConjugationParts: true,
	})
}

function generateSentenceFromMatchingFrame({
	difficulty,
	randomNumber,
	requireConjugationParts = false,
}: {
	difficulty: GameDifficulty
	randomNumber: RandomNumberGenerator
	requireConjugationParts?: boolean
}): GeneratedSentence {
	const resolvedDifficulty = resolveDifficulty(difficulty)
	const sentenceFrames = getMatchingSentenceFrames(resolvedDifficulty, requireConjugationParts)
	const sentenceFrame = pick(sentenceFrames, randomNumber)
	const frameContext = createFrameContext({ difficulty: resolvedDifficulty, randomNumber })
	const sentenceParts = pickSentenceParts(sentenceFrame, frameContext, requireConjugationParts)

	return buildGeneratedSentence(sentenceFrame, sentenceParts)
}

function getMatchingSentenceFrames(difficulty: GameDifficulty, requireConjugationParts: boolean) {
	const sentenceFrames = SENTENCE_FRAMES_BY_DIFFICULTY[difficulty]

	if (!requireConjugationParts) return sentenceFrames

	// Conjugation games need a sentence that already contains conjugated Japanese chunks.
	return sentenceFrames.filter((frame) => typeof frame.pickConjugationParts === "function")
}

function pickSentenceParts(
	sentenceFrame: SentenceFrame,
	frameContext: FrameContext,
	requireConjugationParts: boolean,
) {
	if (requireConjugationParts) return sentenceFrame.pickConjugationParts!(frameContext)

	return sentenceFrame.pickParts(frameContext)
}

function buildGeneratedSentence(
	sentenceFrame: SentenceFrame,
	sentenceParts: SentenceFrameParts,
): GeneratedSentence {
	return {
		prompt: formatEnglishPrompt(sentenceFrame.buildEnglish(sentenceParts)),
		japaneseTranslation: sentenceFrame.buildJapanese(sentenceParts),
		templateId: sentenceFrame.id,
	}
}

function resolveDifficulty(difficulty: GameDifficulty): GameDifficulty {
	return SENTENCE_FRAMES_BY_DIFFICULTY[difficulty] ? difficulty : "easy"
}
