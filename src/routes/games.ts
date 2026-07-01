import { Router } from "express"
import type { Request, Response } from "express"
import { HttpError, asyncHandler } from "../errors.js"
import { clearSessionCookie, getSessionToken } from "../middleware/auth.js"
import { validateBody, validateQuery } from "../middleware/validate.js"
import {
	gameCheckSchema,
	gamePromptQuerySchema,
	sandboxCheckSchema,
	translateSchema,
} from "../schemas/games.js"
import {
	assertCanUseChallengeCheck,
	getUserGameQuota,
	recordGameResult,
} from "../services/gameStats.js"
import {
	checkGameAnswer,
	checkSandboxSentence,
	generateGamePrompt,
} from "../services/games.js"
import { getSessionByToken } from "../services/sessions.js"
import { translateJapanese } from "../services/translate.js"
import type { GameCheckResult, GameDifficulty, GameMode } from "../types/game.js"
import type { PublicUser } from "../types/user.js"

const router = Router()

type LogFields = Record<string, unknown>

interface GameCheckBody {
	answer: string
	challengeId: string
	difficulty: GameDifficulty
	mode: GameMode
	prompt: string
}

function formatLogFields(fields: LogFields) {
	return Object.entries(fields)
		.filter(([, value]) => value !== undefined && value !== null && value !== "")
		.map(([key, value]) => `${key}=${value}`)
		.join(" ")
}

function logGameEvent(event: string, fields: LogFields = {}) {
	const details = formatLogFields(fields)

	console.info(`[games] ${event}${details ? ` ${details}` : ""}`)
}

async function sendJapaneseTranslation(req: Request, res: Response) {
	const translation = await translateJapanese(req.validated.body.text)

	res.status(200).send({
		translation,
	})
}

async function getOptionalCurrentUser(req: Request, res: Response): Promise<PublicUser | null> {
	const token = getSessionToken(req)
	if (!token) return null

	try {
		const session = await getSessionByToken(token)
		if (!session) {
			if (res && !res.headersSent) {
				clearSessionCookie(res)
			}
			return null
		}

		return session.user
	} catch (error) {
		console.warn(
			`[games] optional session lookup failed ${formatLogFields({
				requestId: req?.requestId,
			})}`,
			error,
		)
		return null
	}
}

function createLoginRequiredForChallengeChecksError() {
	return new HttpError(401, "Log in to check challenge answers.", {
		code: "LOGIN_REQUIRED_FOR_CHALLENGE_CHECKS",
	})
}

router.get(
	"/prompt",
	validateQuery(gamePromptQuerySchema),
	asyncHandler(async (req, res) => {
		const { mode, difficulty } = req.validated.query
		const promptData = await generateGamePrompt({ mode, difficulty })
		logGameEvent("prompt generated", {
			requestId: req.requestId,
			mode,
			difficulty,
			challengeId: promptData.challengeId,
		})

		res.status(200).json({
			mode,
			difficulty,
			...promptData,
		})
	}),
)

router.post(
	"/check",
	validateBody(gameCheckSchema),
	asyncHandler(async (req, res) => {
		const { answer, challengeId, difficulty, mode, prompt } = req.validated.body
		const currentUser = await getOptionalCurrentUser(req, res)
		if (!currentUser) {
			logGameEvent("check blocked login required", {
				requestId: req.requestId,
				mode,
				difficulty,
				challengeId,
			})
			throw createLoginRequiredForChallengeChecksError()
		}

		const quotaBeforeCheck = await assertCanUseChallengeCheck(currentUser.id, challengeId)
		logGameEvent("check allowed", {
			requestId: req.requestId,
			userId: currentUser.id,
			mode,
			difficulty,
			challengeId,
			remaining: quotaBeforeCheck.remaining,
		})

		const result = await checkGameAnswer(req.validated.body)
		const quota = await recordResultAndGetQuota(currentUser.id, {
			challengeId,
			mode,
			difficulty,
			prompt,
			answer,
			result,
		})
		logGameEvent("check completed", {
			requestId: req.requestId,
			userId: currentUser.id,
			mode,
			difficulty,
			challengeId,
			checker: "ai",
			correct: result.correct,
			remaining: quota.remaining,
		})

		res.status(200).send({
			...result,
			quota,
		})
	}),
)

// Older frontend builds used this as a second request after local correctness.
// Keep it as an AI-backed compatibility route so correctness and feedback stay coupled.
router.post(
	"/feedback",
	validateBody(gameCheckSchema),
	asyncHandler(async (req, res) => {
		const { answer, challengeId, difficulty, mode, prompt } = req.validated.body
		const currentUser = await getOptionalCurrentUser(req, res)
		if (!currentUser) {
			logGameEvent("feedback blocked login required", {
				requestId: req.requestId,
				mode,
				difficulty,
				challengeId,
			})
			throw createLoginRequiredForChallengeChecksError()
		}

		const quotaBeforeFeedback = await assertCanUseChallengeCheck(currentUser.id, challengeId)
		logGameEvent("feedback allowed", {
			requestId: req.requestId,
			userId: currentUser.id,
			mode,
			difficulty,
			challengeId,
			remaining: quotaBeforeFeedback.remaining,
		})

		const result = await checkGameAnswer(req.validated.body)
		const quota = await recordResultAndGetQuota(currentUser.id, {
			challengeId,
			mode,
			difficulty,
			prompt,
			answer,
			result,
		})
		logGameEvent("feedback completed", {
			requestId: req.requestId,
			userId: currentUser.id,
			mode,
			difficulty,
			challengeId,
			correct: result.correct,
			remaining: quota.remaining,
		})

		res.status(200).send({
			...result,
			quota,
		})
	}),
)

async function recordResultAndGetQuota(
	userId: number,
	{
		challengeId,
		mode,
		difficulty,
		prompt,
		answer,
		result,
	}: GameCheckBody & { result: GameCheckResult },
) {
	const didRecord = await recordGameResult({
		userId,
		challengeId,
		mode,
		difficulty,
		prompt,
		answer,
		correct: result.correct,
		feedback: result.feedback,
	})
	const quota = await getUserGameQuota(userId)
	logGameEvent("result saved", {
		userId,
		mode,
		difficulty,
		challengeId,
		recorded: didRecord,
		remaining: quota.remaining,
	})

	return quota
}

router.post(
	"/sandbox/check-japanese",
	validateBody(sandboxCheckSchema),
	asyncHandler(async (req, res) => {
		const result = await checkSandboxSentence(req.validated.body)

		res.status(200).send(result)
	}),
)

router.post(
	"/sandbox/translate-japanese",
	validateBody(translateSchema),
	asyncHandler(sendJapaneseTranslation),
)

router.post("/translate", validateBody(translateSchema), asyncHandler(sendJapaneseTranslation))

export default router
