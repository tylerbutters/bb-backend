import "../env.js"
import { HttpError } from "../errors.js"
import OpenAI from "openai"
import type { GameCheckResult, GameCheckerContext } from "../types/game.js"

// AI configuration must not prevent health checks and local prompts from starting.
let openai: OpenAI | undefined

const DEFAULT_FEEDBACK_MODEL = "gpt-5.4-mini"
const DEFAULT_FEEDBACK_MAX_OUTPUT_TOKENS = 120
const OPENAI_REASONING_EFFORTS = new Set(["minimal", "low", "medium", "high"])
const OPENAI_TEXT_VERBOSITIES = new Set(["low", "medium", "high"])

type OpenAIReasoningEffort = "minimal" | "low" | "medium" | "high"
type OpenAITextVerbosity = "low" | "medium" | "high"

interface OpenAIStatusError {
	status?: number
	message?: string
}

interface GameAnswerCheckInput {
	gameTitle: string
	prompt: string
	answer: string
	checkInstructions: string
	checkerContext: GameCheckerContext | null
}

async function createResponse(payload: Record<string, unknown>) {
	if (!process.env.OPENAI_API_KEY) {
		throw new HttpError(503, "AI service is not configured.", {
			code: "AI_SERVICE_NOT_CONFIGURED",
			logMessage: "OPENAI_API_KEY is not configured.",
		})
	}

	try {
		openai ??= new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
		return await openai.responses.create({
			model: process.env.OPENAI_FEEDBACK_MODEL || DEFAULT_FEEDBACK_MODEL,
			reasoning: {
				effort: feedbackReasoningEffort(),
			},
			text: {
				verbosity: feedbackTextVerbosity(),
			},
			max_output_tokens: feedbackMaxOutputTokens(),
			...payload,
		})
	} catch (error) {
		throw normalizeOpenAIError(error)
	}
}

function feedbackReasoningEffort(): OpenAIReasoningEffort {
	const configuredValue = process.env.OPENAI_FEEDBACK_REASONING_EFFORT
	return OPENAI_REASONING_EFFORTS.has(configuredValue || "")
		? (configuredValue as OpenAIReasoningEffort)
		: "low"
}

function feedbackTextVerbosity(): OpenAITextVerbosity {
	const configuredValue = process.env.OPENAI_FEEDBACK_VERBOSITY
	return OPENAI_TEXT_VERBOSITIES.has(configuredValue || "")
		? (configuredValue as OpenAITextVerbosity)
		: "low"
}

function feedbackMaxOutputTokens() {
	const configuredValue = Number(process.env.OPENAI_FEEDBACK_MAX_OUTPUT_TOKENS)

	return Number.isFinite(configuredValue) && configuredValue > 0
		? configuredValue
		: DEFAULT_FEEDBACK_MAX_OUTPUT_TOKENS
}

function normalizeOpenAIError(error: unknown) {
	const statusError = error && typeof error === "object" ? (error as OpenAIStatusError) : {}
	const status = statusError.status
	const message =
		status === 429 ? "AI service is rate limited right now." : "AI service is unavailable right now."
	const responseStatus =
		status === 408 || status === 504
			? 504
			: status === 429 || (typeof status === "number" && status >= 500)
				? 503
				: 502

	return new HttpError(responseStatus, message, {
		code: "AI_SERVICE_ERROR",
		cause: error,
		logMessage: `OpenAI request failed${status ? ` with ${status}` : ""}: ${statusError.message || "Unknown provider error"}`,
	})
}

export async function checkJapaneseGameAnswer({
	gameTitle,
	prompt,
	answer,
	checkInstructions,
	checkerContext,
}: GameAnswerCheckInput): Promise<GameCheckResult> {
	const response = await createResponse({
		instructions: [
			`You judge beginner Japanese ${gameTitle} answers.`,
			checkInstructions,
			"Use checkerContext when present. It is backend-only guidance, not user-visible text.",
			"Return only valid JSON.",
			"The JSON must have these fields: correct boolean, feedback string.",
			"Do not wrap the JSON in markdown.",
			"If incorrect, give concise, helpful feedback without being harsh.",
			"Give feedback in English.",
		].join(" "),
		input: JSON.stringify({
			prompt,
			answer,
			...(checkerContext ? { checkerContext } : {}),
		}),
	})

	const rawText = String(response.output_text || "").trim()

	try {
		const result = JSON.parse(rawText)

		return {
			correct: Boolean(result.correct),
			feedback: String(result.feedback || "").trim(),
		}
	} catch {
		throw new HttpError(502, "AI service returned invalid game feedback.", {
			code: "AI_INVALID_RESPONSE",
			logMessage: `Invalid JSON from OpenAI: ${rawText}`,
		})
	}
}

export async function checkJapaneseTranslation({
	englishSentence,
	japaneseSentence,
}: {
	englishSentence: string
	japaneseSentence: string
}) {
	return checkJapaneseGameAnswer({
		gameTitle: "sentence translation",
		prompt: englishSentence,
		answer: japaneseSentence,
		checkInstructions: [
			"The prompt is an English sentence.",
			"The answer is the learner's Japanese sentence.",
			"Compare the English sentence with the learner's Japanese sentence.",
			"Mark correct when the Japanese naturally communicates the same meaning, even if wording differs.",
		].join(" "),
		checkerContext: null,
	})
}
