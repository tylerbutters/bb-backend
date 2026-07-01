import { randomUUID } from "node:crypto"
import { HttpError } from "../errors.js"
import { GAME_MODES } from "../gameModes.js"
import { generateGameChallengeContent } from "./gamePromptGeneration/gamePromptGenerator.js"
import {
	buildAcceptedJapaneseAnswerTexts,
	buildJapaneseAnswerFeedbackParts,
	buildJapaneseAnswerFeedbackText,
	normalizeJapaneseAnswerText,
} from "./gamePromptGeneration/answerText.js"
import {
	cacheGameChallengeResult,
	findGameChallenge,
	getCachedGameChallengeResult,
	saveGameChallenge,
} from "./gameChallengeStore.js"
import { checkJapaneseGameAnswer } from "./sentences.js"
import type {
	GameCheckInput,
	GameCheckResult,
	GameCheckerContext,
	GameDifficulty,
	GameMode,
	RandomNumberGenerator,
	SentenceChunk,
} from "../types/game.js"

const GAME_CHECK_INSTRUCTIONS = {
	translate: [
		"The prompt is an English sentence.",
		"The answer is the learner's Japanese sentence.",
		"Compare the English sentence with the learner's Japanese sentence.",
		"Mark correct when the Japanese naturally communicates the same meaning, even if wording differs.",
	].join(" "),
	conjugations: [
		"The prompt is an English sentence that requires a specific Japanese verb or adjective conjugation.",
		"The answer is the learner's Japanese sentence.",
		"This exercise is focused only on conjugation.",
		"Mark correct when the answer uses the required conjugation on the intended verb or adjective.",
		"Do not mark incorrect or give feedback about particles, word order, vocabulary, or other non-conjugation issues unless they make the target conjugation impossible to identify.",
	].join(" "),
	"fix sentence": [
		"The prompt is an English target meaning.",
		"The learner was given Japanese sentence elements with one or more mistakes.",
		"The answer is the learner's corrected Japanese sentence.",
		"Mistakes may include wrong conjugations, wrong particles, wrong words, extra words, or word order problems.",
		"This exercise is focused on finding and fixing all mistakes in the provided sentence elements.",
		"Mark correct when the answer fixes those mistakes and still communicates the target meaning.",
		"Do not mark incorrect or give feedback about optional phrasing differences unless they change the target meaning or leave one of the provided mistakes unfixed.",
	].join(" "),
	particles: [
		"The prompt is an English target meaning for a Japanese sentence with missing particles.",
		"The answer is the learner's completed Japanese sentence.",
		"This exercise is focused only on particle choice.",
		"Mark correct when the learner chose fitting particles for the provided sentence elements.",
		"Do not mark incorrect or give feedback about conjugation, word order, vocabulary, or other non-particle issues unless they make the particle choices impossible to identify.",
	].join(" "),
	reorder: [
		"The prompt is an English target meaning.",
		"The learner was given the Japanese sentence elements in the wrong order.",
		"The answer is the learner's reordered Japanese sentence.",
		"This exercise is focused only on word order.",
		"Mark correct when the provided sentence elements are in a natural order for the target meaning.",
		"Do not mark incorrect or give feedback about particles, conjugation, vocabulary, or other non-order issues unless they make the word order impossible to identify.",
	].join(" "),
}

const CHECKER_CONTEXT_RULES = {
	translate: {
		targetSkill: "translation",
		strictness: "flexible",
		instruction:
			"If checkerContext.referenceAnswers is provided, use those answers as example translations, not the only correct answers. Accept other natural Japanese that communicates the same meaning.",
	},
	conjugations: {
		targetSkill: "conjugation",
		strictness: "strict",
		instruction:
			"If checkerContext.referenceAnswers is provided, use those answers and targetConjugations as the expected conjugation target. Accept kanji/kana and minor spacing variation, but the practiced conjugation must be correct.",
	},
	"fix sentence": {
		targetSkill: "fix-mistake",
		strictness: "flexible",
		instruction:
			"If checkerContext.referenceAnswers is provided, use them as example corrections, not exhaustive answers. Accept other natural answers when they fix all provided conjugation, particle, word, extra-word, and word-order mistakes while preserving the target meaning.",
	},
	particles: {
		targetSkill: "particles",
		strictness: "strict",
		instruction:
			"If checkerContext.referenceAnswers is provided, use those answers and particleSlots as strong guidance for the expected particles. Accept kanji/kana and minor spacing variation, but the practiced particle choices should match their intended function.",
	},
	reorder: {
		targetSkill: "word-order",
		strictness: "flexible",
		instruction:
			"If checkerContext.referenceAnswers is provided, use them as one natural order, not the only correct order. Accept other natural orders when they preserve the target meaning and use the provided sentence parts coherently.",
	},
}

const SANDBOX_CHECK_INSTRUCTIONS = [
	"The prompt is only context; there is no target translation.",
	"The answer is a standalone Japanese sentence built by a beginner learner.",
	"Mark correct when the sentence is grammatical, natural enough, and understandable Japanese.",
	"Do not mark incorrect only because punctuation is missing or because several natural phrasings are possible.",
	"If incorrect, explain the main grammar or word-choice issue and suggest a concise fix.",
].join(" ")

const ATTACHED_PARTICLES = new Set([
	"から",
	"は",
	"も",
	"が",
	"を",
	"に",
	"へ",
	"で",
	"と",
	"こそ",
	"さえ",
	"しか",
	"ばかり",
	"だけ",
	"のみ",
	"の",
	"な",
])

const CONJUGATION_HELPER_WORDS = new Set([
	"たい",
	"たかった",
	"ほしい",
	"欲しい",
	"ない",
	"なかった",
	"ません",
	"ました",
	"られる",
	"れる",
	"させる",
	"せる",
	"せられる",
])

interface NormalizedJapaneseWord {
	kanji: string
	kana: string
	particle?: string
}

type CheckAnswer = (input: {
	gameTitle: string
	prompt: string
	answer: string
	checkInstructions: string
	checkerContext: GameCheckerContext | null
}) => Promise<GameCheckResult>

interface SavedChallengeCheckDataInput extends GameCheckInput {
	difficulty: GameDifficulty
}

function normalizeJapaneseTranslationWords(words: unknown): NormalizedJapaneseWord[] {
	if (!Array.isArray(words)) return []

	return words
		.map((word) => {
			const wordData = word && typeof word === "object" ? (word as SentenceChunk) : {}
			const normalizedWord: {
				kanji: string
				kana: string
				particle?: string
			} = {
				kanji: String(wordData.kanji || "").trim(),
				kana: String(wordData.kana || "").trim(),
			}
			const particle = String(wordData.particle || "").trim()

			if (particle) normalizedWord.particle = particle

			return normalizedWord
		})
		.filter((word) => word.kanji && word.kana)
}

function hasStandaloneAttachedParticle(words: NormalizedJapaneseWord[]) {
	return words.some(
		(word) => word.kanji === word.kana && ATTACHED_PARTICLES.has(word.kanji) && !word.particle,
	)
}

function hasConjugationHelperWord(words: NormalizedJapaneseWord[]) {
	return words.some((word) => {
		const values = [word.kanji, word.kana]
		return values.some((value) => CONJUGATION_HELPER_WORDS.has(value))
	})
}

export function validateConjugationPrompt(data: { prompt?: unknown; japaneseTranslation?: unknown }) {
	const prompt = String(data?.prompt || "").trim()
	const japaneseTranslation = normalizeJapaneseTranslationWords(data?.japaneseTranslation)

	if (
		!prompt ||
		japaneseTranslation.length === 0 ||
		hasConjugationMetadata(data?.japaneseTranslation) ||
		hasStandaloneAttachedParticle(japaneseTranslation) ||
		hasConjugationHelperWord(japaneseTranslation)
	) {
		throw new HttpError(502, "Prompt generator returned an invalid conjugation prompt.", {
			code: "AI_INVALID_RESPONSE",
			logMessage: `Invalid conjugation prompt: ${JSON.stringify(data)}`,
		})
	}

	return {
		prompt,
		japaneseTranslation,
	}
}

function hasConjugationMetadata(words: unknown) {
	if (!Array.isArray(words)) return false

	return words.some(
		(word) => word && typeof word === "object" && Object.hasOwn(word, "conjugation"),
	)
}

function gameModeError(mode: unknown) {
	return new HttpError(400, "Game mode is not supported.", {
		code: "UNSUPPORTED_GAME_MODE",
		details: {
			mode,
			supportedModes: GAME_MODES,
		},
	})
}

export function getGameCheckInstructions(mode: GameMode) {
	const checkInstructions = GAME_CHECK_INSTRUCTIONS[mode]
	if (!checkInstructions) throw gameModeError(mode)

	return checkInstructions
}

export async function generateGamePrompt({
	mode,
	difficulty = "easy",
	randomNumber = Math.random,
}: {
	mode: GameMode
	difficulty?: GameDifficulty
	randomNumber?: RandomNumberGenerator
}) {
	const generatedChallenge = generateGameChallengeContent({ mode, difficulty, randomNumber })
	if (!generatedChallenge) throw gameModeError(mode)

	const challengeId = randomUUID()
	const promptData = generatedChallenge.prompt
	const checkerContext = buildGameCheckerContext({
		mode,
		expectedJapaneseTranslation: generatedChallenge.expectedJapaneseTranslation,
		promptJapaneseTranslation: promptData.japaneseTranslation,
	})

	saveGameChallenge({
		challengeId,
		mode,
		difficulty,
		prompt: promptData.prompt,
		checkerContext,
	})

	return {
		...promptData,
		challengeId,
	}
}

export async function checkGameAnswer(
	{ mode, prompt, answer, challengeId, difficulty = "easy" }: GameCheckInput,
	{ checkAnswer = checkJapaneseGameAnswer }: { checkAnswer?: CheckAnswer } = {},
) {
	const checkInstructions = getGameCheckInstructions(mode)
	const { challenge, answerKey } = getSavedChallengeCheckData({
		mode,
		prompt,
		answer,
		challengeId,
		difficulty,
	})
	const cachedResult = getCachedGameChallengeResult(challenge, answerKey)
	if (cachedResult) return cachedResult
	const checkerContext = challenge?.checkerContext || null

	const result = await checkAnswer({
		gameTitle: mode,
		prompt,
		answer,
		checkInstructions: appendCheckerContextInstructions({
			checkInstructions,
			mode,
			checkerContext,
		}),
		checkerContext,
	})
	if (challenge) {
		cacheGameChallengeResult(challenge, answerKey, result)
	}

	return result
}

export async function checkSandboxSentence(
	{ answer }: { answer: string },
	{ checkAnswer = checkJapaneseGameAnswer }: { checkAnswer?: CheckAnswer } = {},
) {
	return checkAnswer({
		gameTitle: "sandbox sentence check",
		prompt: "Evaluate the learner's standalone Japanese sentence.",
		answer,
		checkInstructions: SANDBOX_CHECK_INSTRUCTIONS,
		checkerContext: null,
	})
}

function buildGameCheckerContext({
	mode,
	expectedJapaneseTranslation,
	promptJapaneseTranslation,
}: {
	mode: GameMode
	expectedJapaneseTranslation: SentenceChunk[]
	promptJapaneseTranslation?: SentenceChunk[]
}): GameCheckerContext | null {
	if (!Array.isArray(expectedJapaneseTranslation) || expectedJapaneseTranslation.length === 0) {
		return null
	}

	const contextRule = CHECKER_CONTEXT_RULES[mode]
	if (!contextRule) return null

	return stripEmptyFields({
		targetSkill: contextRule.targetSkill,
		strictness: contextRule.strictness,
		referenceAnswers: buildAcceptedJapaneseAnswerTexts(expectedJapaneseTranslation),
		referenceAnswer: buildJapaneseAnswerFeedbackText(expectedJapaneseTranslation),
		referenceAnswerParts: buildJapaneseAnswerFeedbackParts(expectedJapaneseTranslation),
		shownJapaneseParts: buildJapaneseAnswerFeedbackParts(promptJapaneseTranslation || []),
		targetConjugations: buildTargetConjugations(expectedJapaneseTranslation),
		particleSlots: buildParticleSlots(expectedJapaneseTranslation),
	})
}

function appendCheckerContextInstructions({
	checkInstructions,
	mode,
	checkerContext,
}: {
	checkInstructions: string
	mode: GameMode
	checkerContext: GameCheckerContext | null
}) {
	if (!checkerContext) return checkInstructions

	const contextInstruction = CHECKER_CONTEXT_RULES[mode]?.instruction
	if (!contextInstruction) return checkInstructions

	return [checkInstructions, contextInstruction].join(" ")
}

function buildTargetConjugations(sentenceChunks: SentenceChunk[]) {
	if (!Array.isArray(sentenceChunks)) return []

	const expectedParts = buildJapaneseAnswerFeedbackParts(sentenceChunks)

	return sentenceChunks
		.map((chunk, index) => {
			const conjugation = Array.isArray(chunk?.conjugation) ? chunk.conjugation : []
			if (conjugation.length === 0) return null

			return {
				base: readableChunkBase(chunk),
				expected: expectedParts[index],
				conjugation: conjugation.map(conjugationStepLabel).filter(Boolean),
			}
		})
		.filter(Boolean)
}

function buildParticleSlots(sentenceChunks: SentenceChunk[]) {
	if (!Array.isArray(sentenceChunks)) return []

	const expectedParts = buildJapaneseAnswerFeedbackParts(sentenceChunks)

	return sentenceChunks
		.map((chunk, index) => {
			const particle = String(chunk?.particle || "").trim()
			if (!particle) return null

			return {
				word: readableChunkBase(chunk),
				particle,
				expected: expectedParts[index],
			}
		})
		.filter(Boolean)
}

function readableChunkBase(chunk: SentenceChunk) {
	return [chunk?.kanji, chunk?.kana].filter(Boolean).join(" / ")
}

function conjugationStepLabel(step: unknown) {
	if (typeof step === "string") return step
	if (step && typeof step === "object") {
		const stepData = step as { type?: unknown; text?: unknown }
		return String(stepData.type || stepData.text || "")
	}

	return ""
}

function stripEmptyFields(data: Record<string, unknown>): GameCheckerContext {
	return Object.fromEntries(
		Object.entries(data).filter(([, value]) => {
			if (Array.isArray(value)) return value.length > 0
			if (value && typeof value === "object") return Object.keys(value).length > 0

			return value !== undefined && value !== null && value !== ""
		}),
	) as GameCheckerContext
}

function getSavedChallengeCheckData({
	mode,
	prompt,
	answer,
	challengeId,
	difficulty,
}: SavedChallengeCheckDataInput) {
	return {
		challenge: findGameChallenge({ challengeId, mode, difficulty, prompt }),
		answerKey: normalizeJapaneseAnswerText(answer),
	}
}
