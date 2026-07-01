import { buildWordChunk } from "../promptData/wordChunks.js"
import { pick } from "../sentenceFrames/frameHelpers.js"
import { scrambleSentenceChunks } from "./reorder.js"
import type {
	ConjugationStep,
	GameDifficulty,
	RandomNumberGenerator,
	SentenceChunk,
} from "../../../types/game.js"

type MistakeType = "particle" | "word" | "conjugation" | "word-order" | "extra-word"

interface ChunkMistake {
	kind: "chunk"
	type: MistakeType
	conflictKey: string
	index: number
	applyChunk(wordData: SentenceChunk): SentenceChunk
}

interface SentenceMistake {
	kind: "sentence"
	type: MistakeType
	conflictKey: string
	applySentence(sentenceChunks: SentenceChunk[]): SentenceChunk[]
}

type FixSentenceMistake = ChunkMistake | SentenceMistake

const MISTAKE_COUNT_BY_DIFFICULTY: Record<GameDifficulty, number> = {
	easy: 1,
	medium: 2,
	hard: 3,
}

const EXTRA_WORDS: Array<{ key: string; particle: string | null }> = [
	{ key: "book", particle: "を" },
	{ key: "school", particle: "に" },
	{ key: "tea", particle: "を" },
	{ key: "today", particle: null },
]

export function buildSentenceWithMistakes(
	sentenceChunks: SentenceChunk[],
	difficulty: GameDifficulty,
	randomNumber: RandomNumberGenerator,
) {
	const selectedMistakes = selectFixSentenceMistakes(sentenceChunks, difficulty, randomNumber)
	if (selectedMistakes.length === 0) {
		return sentenceChunks.map((wordData) => ({ ...wordData }))
	}

	const mistakesByChunkIndex = new Map(
		selectedMistakes
			.filter(isChunkMistake)
			.map((mistake) => [mistake.index, mistake]),
	)
	const sentenceMistakes = selectedMistakes.filter(isSentenceMistake)

	const chunksWithWordMistakes = sentenceChunks.map((wordData, index) => {
		const selectedMistake = mistakesByChunkIndex.get(index)
		if (!selectedMistake) return { ...wordData }

		return selectedMistake.applyChunk(wordData)
	})

	return sentenceMistakes.reduce(
		(currentChunks, mistake) => mistake.applySentence(currentChunks),
		chunksWithWordMistakes,
	)
}

function isChunkMistake(mistake: FixSentenceMistake): mistake is ChunkMistake {
	return mistake.kind === "chunk"
}

function isSentenceMistake(mistake: FixSentenceMistake): mistake is SentenceMistake {
	return mistake.kind === "sentence"
}

function selectFixSentenceMistakes(
	sentenceChunks: SentenceChunk[],
	difficulty: GameDifficulty,
	randomNumber: RandomNumberGenerator,
) {
	const mistakeCount = MISTAKE_COUNT_BY_DIFFICULTY[difficulty] || MISTAKE_COUNT_BY_DIFFICULTY.easy
	const selectedMistakes: FixSentenceMistake[] = []
	let availableMistakes = buildFixSentenceMistakeCandidates(sentenceChunks, difficulty)

	while (selectedMistakes.length < mistakeCount && availableMistakes.length > 0) {
		const selectedMistake = pick(availableMistakes, randomNumber)

		selectedMistakes.push(selectedMistake)
		availableMistakes = availableMistakes.filter(
			(mistake) => mistake.conflictKey !== selectedMistake.conflictKey,
		)
	}

	return selectedMistakes
}

function buildFixSentenceMistakeCandidates(
	sentenceChunks: SentenceChunk[],
	difficulty: GameDifficulty,
): FixSentenceMistake[] {
	const allowedTypes = getMistakeTypesForDifficulty(difficulty)
	const particleCandidates = sentenceChunks
		.map((wordData, index) => ({ wordData, index }))
		.filter(({ wordData }) => wordData.particle && getMistakeParticleForRole(wordData))
		.sort(
			(a, b) => getMistakeRolePriority(a.wordData.role) - getMistakeRolePriority(b.wordData.role),
		)
		.map(({ wordData, index }) => ({
			kind: "chunk",
			type: "particle",
			conflictKey: `chunk:${index}`,
			index,
			applyChunk: () => ({
				...wordData,
				particle: getMistakeParticleForRole(wordData),
			}),
		}) satisfies ChunkMistake)
		.filter((mistake) => allowedTypes.has(mistake.type))

	const wordCandidates = sentenceChunks
		.map((wordData, index) => ({ wordData, index }))
		.filter(({ wordData }) => getMistakeVocabularyKey(wordData))
		.map(({ wordData, index }) => ({
			kind: "chunk",
			type: "word",
			conflictKey: `chunk:${index}`,
			index,
			applyChunk: () => ({
				...buildWordChunk(getMistakeVocabularyKey(wordData)!, wordData.particle || null),
				key: getMistakeVocabularyKey(wordData)!,
				role: wordData.role,
				...(wordData.conjugation ? { conjugation: wordData.conjugation } : {}),
			}),
		}) satisfies ChunkMistake)
		.filter((mistake) => allowedTypes.has(mistake.type))

	const conjugationCandidates = sentenceChunks
		.map((wordData, index) => ({ wordData, index }))
		.filter(({ wordData }) => getMistakeConjugation(wordData))
		.map(({ wordData, index }) => ({
			kind: "chunk",
			type: "conjugation",
			conflictKey: `chunk:${index}`,
			index,
			applyChunk: () => ({
				...wordData,
				conjugation: getMistakeConjugation(wordData)!,
			}),
		}) satisfies ChunkMistake)
		.filter((mistake) => allowedTypes.has(mistake.type))

	return [
		...particleCandidates,
		...wordCandidates,
		...conjugationCandidates,
		...buildSentenceLevelMistakeCandidates(sentenceChunks).filter((mistake) =>
			allowedTypes.has(mistake.type),
		),
	]
}

function getMistakeTypesForDifficulty(difficulty: GameDifficulty) {
	const typesByDifficulty: Record<GameDifficulty, Set<MistakeType>> = {
		easy: new Set(["particle", "word", "conjugation", "word-order"]),
		medium: new Set(["particle", "word", "conjugation", "word-order", "extra-word"]),
		hard: new Set(["particle", "word", "conjugation", "word-order", "extra-word"]),
	}

	return typesByDifficulty[difficulty] || typesByDifficulty.easy
}

function buildSentenceLevelMistakeCandidates(sentenceChunks: SentenceChunk[]): SentenceMistake[] {
	const candidates: SentenceMistake[] = []

	if (sentenceChunks.length > 2) {
		candidates.push({
			kind: "sentence",
			type: "word-order",
			conflictKey: "sentence:word-order",
			applySentence: scrambleSentenceChunks,
		})
	}

	const extraWord = getExtraWordChunk(sentenceChunks)
	if (extraWord) {
		candidates.push({
			kind: "sentence",
			type: "extra-word",
			conflictKey: "sentence:extra-word",
			applySentence: (chunks: SentenceChunk[]) => {
				const insertionIndex = Math.max(chunks.length - 1, 0)
				return [
					...chunks.slice(0, insertionIndex),
					extraWord,
					...chunks.slice(insertionIndex),
				]
			},
		})
	}

	return candidates
}

function getMistakeRolePriority(role?: string) {
	const priorityByRole: Record<string, number> = {
		object: 0,
		destination: 1,
		place: 2,
		agent: 3,
		companion: 4,
		weather: 5,
		subject: 6,
	}

	return role ? priorityByRole[role] ?? 10 : 10
}

function getMistakeParticleForRole(wordData: SentenceChunk) {
	const wrongParticlesByRole: Record<string, string> = {
		subject: wordData.particle === "は" ? "が" : "は",
		object: wordData.particle === "を" ? "に" : "を",
		place: wordData.particle === "で" ? "に" : "で",
		destination: wordData.particle === "に" ? "を" : "に",
		agent: wordData.particle === "に" ? "と" : "に",
		companion: wordData.particle === "と" ? "に" : "と",
		weather: wordData.particle === "が" ? "は" : "が",
	}

	return wordData.role ? wrongParticlesByRole[wordData.role] : undefined
}

function getMistakeVocabularyKey(wordData: SentenceChunk) {
	const wrongWordsByKey: Record<string, string> = {
		book: "sushi",
		sushi: "book",
		water: "tea",
		tea: "water",
		japanese: "book",
		movie: "book",
		letter: "newspaper",
		newspaper: "letter",
		rice: "sushi",
		school: "station",
		station: "school",
		library: "home",
		home: "library",
		room: "school",
		store: "library",
		park: "school",
		company: "school",
		hospital: "library",
		restaurant: "store",
		classroom: "school",
		office: "company",
		supermarket: "store",
		movieTheater: "school",
		new: "old",
		old: "new",
		big: "small",
		small: "big",
		quiet: "simple",
		simple: "quiet",
		difficult: "simple",
		fun: "quiet",
		important: "simple",
		expensive: "cheap",
		cheap: "expensive",
		quickly: "slowly",
		slowly: "quickly",
		well: "sometimes",
		sometimes: "well",
		today: "yesterday",
		yesterday: "tomorrow",
		tomorrow: "today",
		often: "sometimes",
		usually: "sometimes",
		eat: "drink",
		drink: "eat",
		read: "write",
		write: "read",
		study: "read",
		buy: "read",
		watch: "read",
		speak: "study",
		listen: "speak",
		use: "buy",
		make: "buy",
		praise: "read",
		go: "come",
		coffee: "tea",
		lunch: "rice",
		homework: "book",
		phone: "book",
	}

	return wordData.key ? wrongWordsByKey[wordData.key] : undefined
}

function getMistakeConjugation(wordData: SentenceChunk): ConjugationStep[] | null {
	const conjugation = Array.isArray(wordData.conjugation) ? wordData.conjugation : []
	if (conjugation.length === 0) return null

	const replacementIndex = conjugation.findIndex((step) =>
		getMistakeConjugationStep(step),
	)
	if (replacementIndex === -1) return null

	return conjugation
		.map((step, index) => (index === replacementIndex ? getMistakeConjugationStep(step) : step))
		.filter((step): step is ConjugationStep => Boolean(step))
}

function getMistakeConjugationStep(step: ConjugationStep): ConjugationStep | null {
	const type = typeof step === "string" ? step : step?.type || step?.text || ""
	const wrongTypeByType: Record<string, string> = {
		causative: "passive",
		negative: "past",
		passive: "causative",
		past: "negative",
		potential: "passive",
		te: "past",
		want: "negative",
	}
	const wrongType = wrongTypeByType[type]
	if (!wrongType) return null

	if (typeof step === "string") return wrongType

	const { text, ...stepWithoutText } = step
	return { ...stepWithoutText, type: wrongType }
}

function getExtraWordChunk(sentenceChunks: SentenceChunk[]) {
	const existingKeys = new Set(sentenceChunks.map((wordData) => wordData.key))
	const extraWord = EXTRA_WORDS.find((wordData) => !existingKeys.has(wordData.key))
	if (!extraWord) return null

	return {
		...buildWordChunk(extraWord.key, extraWord.particle),
		key: extraWord.key,
		role: "extra",
	}
}
