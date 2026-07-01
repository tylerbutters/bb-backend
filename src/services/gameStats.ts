import { db } from "../db.js"
import { HttpError } from "../errors.js"
import type { QueryFunction, QueryParams } from "../types/database.js"
import type { GameDifficulty, GameStatFilter } from "../types/game.js"

export const TRACKED_GAME_MODES = [
	{ mode: "translate", label: "Translate" },
	{ mode: "conjugations", label: "Conjugate" },
	{ mode: "fix sentence", label: "Fix mistakes" },
	{ mode: "particles", label: "Particles" },
	{ mode: "reorder", label: "Word order" },
]
export const GAME_DIFFICULTIES = ["easy", "medium", "hard"] as const
export const GAME_STAT_FILTERS = ["all", ...GAME_DIFFICULTIES]
export const DEFAULT_FREE_DAILY_CHALLENGE_LIMIT = 15
export const FREE_STATS_VISIBILITY = "today" as const
export const PREMIUM_STATS_VISIBILITY = "all" as const

const trackedModeLabels = new Map(
	TRACKED_GAME_MODES.map((gameMode) => [gameMode.mode, gameMode.label]),
)
const validDifficulties = new Set<string>(GAME_DIFFICULTIES)
const PREMIUM_PLAN = "premium"

type UserPlan = "free" | "premium"
export type StatsVisibility = typeof FREE_STATS_VISIBILITY | typeof PREMIUM_STATS_VISIBILITY

interface QueryOptions {
	query?: QueryFunction
}

interface TimeQueryOptions extends QueryOptions {
	now?: Date
}

interface StatsCount {
	totalGames: number
	correct: number
	incorrect: number
}

interface StatsInput extends Partial<StatsCount> {
	mode?: string
	label?: string
}

type ModeStatsMap = Map<string, StatsCount>

interface RecordGameResultInput {
	userId: number | string
	challengeId: string
	mode: string
	difficulty?: string
	prompt?: string
	answer?: string
	correct: boolean
	feedback?: string
}

interface UpdateGameResultFeedbackInput {
	userId: number | string
	challengeId: string
	feedback?: string
}

interface GameHistoryFilters {
	mode?: string
	difficulty?: string
	limit?: number
	offset?: number
}

interface HistoryWhereInput {
	mode?: string
	difficulty?: string
	visibility?: StatsVisibility
	now?: Date
}

interface HistoryRow {
	id?: unknown
	challenge_id?: unknown
	mode?: unknown
	difficulty?: unknown
	prompt?: unknown
	answer?: unknown
	correct?: unknown
	feedback?: unknown
	created_at?: unknown
}

export function getFreeDailyChallengeLimit() {
	const configuredLimit = Number(process.env.FREE_DAILY_CHALLENGE_LIMIT)

	return Number.isInteger(configuredLimit) && configuredLimit > 0
		? configuredLimit
		: DEFAULT_FREE_DAILY_CHALLENGE_LIMIT
}

function createUserNotFoundError() {
	return new HttpError(404, "User not found.", {
		code: "USER_NOT_FOUND",
	})
}

function createDailyLimitReachedError(quota: ReturnType<typeof createQuota>) {
	const dailyLimit = getFreeDailyChallengeLimit()

	return new HttpError(
		403,
		`You've used today's ${dailyLimit} challenge checks.`,
		{
			code: "DAILY_GAME_LIMIT_REACHED",
			details: {
				quota,
			},
		},
	)
}

function createChallengeIdRequiredError() {
	return new HttpError(400, "Challenge ID is required for challenge checks.", {
		code: "CHALLENGE_ID_REQUIRED_FOR_CHALLENGE_CHECKS",
	})
}

function normalizePlan(plan: unknown): UserPlan {
	return plan === PREMIUM_PLAN ? PREMIUM_PLAN : "free"
}

function utcDayRange(now = new Date()) {
	const start = new Date(
		Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
	)
	const end = new Date(start.getTime() + 24 * 60 * 60 * 1000)

	return { start, end }
}

function statsVisibilityRange({
	visibility = PREMIUM_STATS_VISIBILITY,
	now = new Date(),
}: {
	visibility?: StatsVisibility
	now?: Date
} = {}) {
	return visibility === FREE_STATS_VISIBILITY ? utcDayRange(now) : null
}

function createQuota({
	plan,
	used,
	resetsAt,
}: {
	plan: unknown
	used: unknown
	resetsAt: Date
}) {
	const normalizedPlan = normalizePlan(plan)
	const normalizedUsed = normalizeCount(used)
	const isPremium = normalizedPlan === PREMIUM_PLAN
	const freeDailyChallengeLimit = getFreeDailyChallengeLimit()
	const remaining = isPremium ? null : Math.max(freeDailyChallengeLimit - normalizedUsed, 0)
	const limit = isPremium ? null : freeDailyChallengeLimit
	const canPlay = isPremium || (remaining ?? 0) > 0

	return {
		plan: normalizedPlan,
		limit,
		used: normalizedUsed,
		remaining,
		resetsAt: resetsAt.toISOString(),
		canPlay,
	}
}

function calculateAccuracy(correct: number, totalGames: number) {
	if (!totalGames) return 0
	return Math.round((correct / totalGames) * 100)
}

function createStats({
	mode,
	label,
	totalGames = 0,
	correct = 0,
	incorrect = 0,
}: StatsInput = {}) {
	return {
		...(mode ? { mode } : {}),
		...(label ? { label } : {}),
		totalGames,
		correct,
		incorrect,
		accuracy: calculateAccuracy(correct, totalGames),
	}
}

function normalizeCount(value: unknown) {
	return Number(value || 0)
}

async function getUserPlan(
	userId: number | string,
	{ query = (sql: string, params?: QueryParams) => db.query(sql, params) }: QueryOptions = {},
) {
	const result = await query(
		`
		SELECT plan
		FROM users
		WHERE id = $1
		`,
		[userId],
	)

	if (result.rowCount === 0) throw createUserNotFoundError()

	return normalizePlan(result.rows[0]?.plan)
}

async function hasRecordedChallengeResult(
	userId: number | string,
	challengeId: string,
	{ query = (sql: string, params?: QueryParams) => db.query(sql, params) }: QueryOptions = {},
) {
	const result = await query(
		`
		SELECT 1
		FROM user_game_results
		WHERE user_id = $1
			AND challenge_id = $2
		LIMIT 1
		`,
		[userId, challengeId],
	)

	return result.rowCount > 0
}

async function countUserGameResultsForUtcDay(
	userId: number | string,
	{
		now = new Date(),
		query = (sql: string, params?: QueryParams) => db.query(sql, params),
	}: TimeQueryOptions = {},
) {
	const { start, end } = utcDayRange(now)
	const result = await query(
		`
		SELECT COUNT(*) AS used
		FROM user_game_results
		WHERE user_id = $1
			AND created_at >= $2
			AND created_at < $3
		`,
		[userId, start, end],
	)

	return {
		used: normalizeCount(result.rows[0]?.used),
		resetsAt: end,
	}
}

export async function getUserGameQuota(
	userId: number | string,
	{
		now = new Date(),
		query = (sql: string, params?: QueryParams) => db.query(sql, params),
	}: TimeQueryOptions = {},
) {
	const [plan, dailyUsage] = await Promise.all([
		getUserPlan(userId, { query }),
		countUserGameResultsForUtcDay(userId, { now, query }),
	])

	return createQuota({
		plan,
		used: dailyUsage.used,
		resetsAt: dailyUsage.resetsAt,
	})
}

export async function assertCanUseChallengeCheck(
	userId: number | string,
	challengeId: string,
	{
		now = new Date(),
		query = (sql: string, params?: QueryParams) => db.query(sql, params),
	}: TimeQueryOptions = {},
) {
	if (!challengeId) throw createChallengeIdRequiredError()

	const alreadyRecorded = await hasRecordedChallengeResult(userId, challengeId, { query })
	const quota = await getUserGameQuota(userId, { now, query })

	if (alreadyRecorded || quota.canPlay) return quota

	throw createDailyLimitReachedError(quota)
}

function normalizeDifficulty(difficulty: unknown): GameDifficulty | null {
	const normalizedDifficulty = String(difficulty || "")
	return validDifficulties.has(normalizedDifficulty)
		? (normalizedDifficulty as GameDifficulty)
		: null
}

function createModeAccumulator() {
	return new Map(
		TRACKED_GAME_MODES.map(({ mode }) => [
			mode,
			{ totalGames: 0, correct: 0, incorrect: 0 },
		]),
	)
}

function addStats(
	statsByMode: ModeStatsMap | undefined,
	{ mode, totalGames, correct, incorrect }: StatsCount & { mode: string },
) {
	if (!statsByMode) return

	const stats = statsByMode.get(mode)
	if (!stats) return

	stats.totalGames += totalGames
	stats.correct += correct
	stats.incorrect += incorrect
}

function createStatsGroup(statsByMode: ModeStatsMap) {
	const games = TRACKED_GAME_MODES.map(({ mode, label }) =>
		createStats({
			mode,
			label,
			...statsByMode.get(mode),
		}),
	)
	const total = games.reduce(
		(summary, game) => ({
			totalGames: summary.totalGames + game.totalGames,
			correct: summary.correct + game.correct,
			incorrect: summary.incorrect + game.incorrect,
		}),
		{ totalGames: 0, correct: 0, incorrect: 0 },
	)

	return {
		total: createStats(total),
		games,
	}
}

export async function recordGameResult(
	{
		userId,
		challengeId,
		mode,
		difficulty = "easy",
		prompt,
		answer,
		correct,
		feedback,
	}: RecordGameResultInput,
	{ query = (sql: string, params?: QueryParams) => db.query(sql, params) }: QueryOptions = {},
) {
	if (!trackedModeLabels.has(mode)) return false
	const recordedDifficulty = difficulty || "easy"
	if (!validDifficulties.has(recordedDifficulty)) return false

	const result = await query(
		`
		INSERT INTO user_game_results (
			user_id,
			challenge_id,
			mode,
			difficulty,
			prompt,
			answer,
			correct,
			feedback
		)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
		ON CONFLICT (user_id, challenge_id) DO NOTHING
		`,
		[
			userId,
			challengeId,
			mode,
			recordedDifficulty,
			prompt || null,
			answer || null,
			Boolean(correct),
			feedback || null,
		],
	)

	return result.rowCount > 0
}

export async function updateGameResultFeedback(
	{ userId, challengeId, feedback }: UpdateGameResultFeedbackInput,
	{ query = (sql: string, params?: QueryParams) => db.query(sql, params) }: QueryOptions = {},
) {
	if (!userId || !challengeId) return false

	const result = await query(
		`
		UPDATE user_game_results
		SET feedback = $3
		WHERE user_id = $1
			AND challenge_id = $2
		`,
		[userId, challengeId, feedback || null],
	)

	return result.rowCount > 0
}

export async function getUserGameStats(
	userId: number | string,
	{
		visibility = PREMIUM_STATS_VISIBILITY,
		now = new Date(),
		query = (sql: string, params?: QueryParams) => db.query(sql, params),
	}: { visibility?: StatsVisibility } & TimeQueryOptions = {},
) {
	const visibilityRange = statsVisibilityRange({ visibility, now })
	const params: unknown[] = [userId]
	const visibilityCondition = visibilityRange
		? `
			AND created_at >= $2
			AND created_at < $3
		`
		: ""

	if (visibilityRange) {
		params.push(visibilityRange.start, visibilityRange.end)
	}

	const result = await query(
		`
		SELECT mode,
			difficulty,
			COUNT(*) AS total_games,
			COUNT(*) FILTER (WHERE correct) AS correct,
			COUNT(*) FILTER (WHERE NOT correct) AS incorrect
		FROM user_game_results
		WHERE user_id = $1
			${visibilityCondition}
		GROUP BY mode, difficulty
		`,
		params,
	)
	const statsByFilter = new Map(
		GAME_STAT_FILTERS.map((difficulty) => [difficulty, createModeAccumulator()]),
	)

	for (const row of result.rows) {
		const mode = String(row.mode || "")
		if (!trackedModeLabels.has(mode)) continue

		const difficulty = normalizeDifficulty(row.difficulty)
		const rowStats = {
			mode,
			totalGames: normalizeCount(row?.total_games),
			correct: normalizeCount(row?.correct),
			incorrect: normalizeCount(row?.incorrect),
		}

		addStats(statsByFilter.get("all"), rowStats)
		if (difficulty) addStats(statsByFilter.get(difficulty), rowStats)
	}

	const byDifficulty = Object.fromEntries(
		GAME_STAT_FILTERS.map((difficulty) => [
			difficulty,
			createStatsGroup(statsByFilter.get(difficulty) || createModeAccumulator()),
		]),
	) as Record<GameStatFilter, ReturnType<typeof createStatsGroup>>

	return {
		...byDifficulty.all,
		byDifficulty,
	}
}

function createHistoryWhereClause({ mode, difficulty, visibility, now }: HistoryWhereInput) {
	const params: unknown[] = []
	const conditions: string[] = []

	function addParam(value: unknown) {
		params.push(value)
		return `$${params.length}`
	}

	conditions.push(`user_id = ${addParam(null)}`)

	if (mode && mode !== "all") {
		conditions.push(`mode = ${addParam(mode)}`)
	}

	if (difficulty && difficulty !== "all") {
		conditions.push(`difficulty = ${addParam(difficulty)}`)
	}

	const visibilityRange = statsVisibilityRange({ visibility, now })
	if (visibilityRange) {
		conditions.push(`created_at >= ${addParam(visibilityRange.start)}`)
		conditions.push(`created_at < ${addParam(visibilityRange.end)}`)
	}

	return { conditions, params }
}

function normalizeHistoryItem(row: HistoryRow) {
	const mode = String(row.mode || "")
	const modeLabel = trackedModeLabels.get(mode) || mode

	return {
		id: Number(row.id),
		challengeId: row.challenge_id,
		mode,
		label: modeLabel,
		difficulty: row.difficulty || null,
		prompt: row.prompt || "",
		answer: row.answer || "",
		correct: Boolean(row.correct),
		feedback: row.feedback || "",
		createdAt: row.created_at,
	}
}

export async function getUserGameHistory(
	userId: number | string,
	{ mode = "all", difficulty = "all", limit = 50, offset = 0 }: GameHistoryFilters = {},
	{
		visibility = PREMIUM_STATS_VISIBILITY,
		now = new Date(),
		query = (sql: string, params?: QueryParams) => db.query(sql, params),
	}: { visibility?: StatsVisibility } & TimeQueryOptions = {},
) {
	const boundedLimit = Math.min(Math.max(Number(limit) || 50, 1), 100)
	const boundedOffset = Math.max(Number(offset) || 0, 0)
	const { conditions, params } = createHistoryWhereClause({
		mode,
		difficulty,
		visibility,
		now,
	})
	params[0] = userId
	params.push(boundedLimit + 1, boundedOffset)

	const limitParam = `$${params.length - 1}`
	const offsetParam = `$${params.length}`
	const result = await query(
		`
		SELECT id,
			challenge_id,
			mode,
			difficulty,
			prompt,
			answer,
			correct,
			feedback,
			created_at
		FROM user_game_results
		WHERE ${conditions.join(" AND ")}
		ORDER BY created_at DESC, id DESC
		LIMIT ${limitParam}
		OFFSET ${offsetParam}
		`,
		params,
	)
	const rows = result.rows.slice(0, boundedLimit)

	return {
		items: rows.map(normalizeHistoryItem),
		hasMore: result.rows.length > boundedLimit,
		nextOffset:
			result.rows.length > boundedLimit ? boundedOffset + boundedLimit : null,
	}
}
