import type { SupportedGameMode } from "../gameModes.js"

export type GameMode = SupportedGameMode
export type GameDifficulty = "easy" | "medium" | "hard"
export type GameStatFilter = GameDifficulty | "all"
export type RandomNumberGenerator = () => number

export interface ConjugationStepObject {
	type?: string
	text?: string
	[key: string]: unknown
}

export type ConjugationStep = string | ConjugationStepObject

export interface SentenceChunk {
	key?: string
	role?: string
	kanji?: string
	kana?: string
	particle?: string | null
	conjugation?: ConjugationStep[]
	form?: {
		number?: string
		[key: string]: unknown
	}
	[key: string]: unknown
}

export interface GameContentProfile {
	vocabLevel?: string
	grammarLevel?: string
	sentenceComplexity?: string
	conjugationLevel?: string
	errorLevel?: string
	particleLevel?: string
	wordOrderLevel?: string
}

export interface GamePromptData {
	prompt: string
	source?: "generated"
	templateId?: string
	gameProfile?: GameContentProfile
	japaneseTranslation?: SentenceChunk[]
	challengeId?: string
}

export interface GeneratedGameChallenge {
	prompt: GamePromptData
	expectedJapaneseTranslation: SentenceChunk[]
}

export interface GeneratedSentence {
	prompt: string
	japaneseTranslation: SentenceChunk[]
	templateId: string
}

export interface GameCheckResult {
	correct: boolean
	feedback: string
}

export interface GameCheckerContext {
	targetSkill?: string
	strictness?: string
	referenceAnswers?: string[]
	referenceAnswer?: string
	referenceAnswerParts?: string[]
	shownJapaneseParts?: string[]
	targetConjugations?: Array<Record<string, unknown>>
	particleSlots?: Array<Record<string, unknown>>
}

export interface GameCheckInput {
	mode: GameMode
	prompt: string
	answer: string
	challengeId?: string
	difficulty?: GameDifficulty
}
