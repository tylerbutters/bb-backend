import { Router } from "express"
import type { Request, Response } from "express"
import { asyncHandler } from "../errors.js"
import { validateBody, validateQuery } from "../middleware/validate.js"
import {
	gameCheckSchema,
	gamePromptQuerySchema,
	sandboxCheckSchema,
	translateSchema,
} from "../schemas/games.js"
import {
	checkGameAnswer,
	checkSandboxSentence,
	generateGamePrompt,
} from "../services/games.js"
import { translateJapanese } from "../services/translate.js"

const router = Router()

type LogFields = Record<string, unknown>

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

// Accounts, quotas and server history are suspended: checking must never touch Postgres.
// Keep /feedback for older clients that used a separate feedback request.
for (const path of ["/check", "/feedback"]) {
 router.post(path, validateBody(gameCheckSchema), asyncHandler(async (req, res) => {
  const result = await checkGameAnswer(req.validated.body)
  res.status(200).json({ ...result, quota: null })
 }))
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
