import { buildWordChunk } from "../promptData/wordChunks.js"
import { pick } from "../sentenceFrames/frameHelpers.js"
import { scrambleSentenceChunks } from "./reorder.js"

const MISTAKE_COUNT_BY_DIFFICULTY = {
	easy: 1,
	medium: 2,
	hard: 3,
}

const EXTRA_WORDS = [
	{ key: "book", particle: "を" },
	{ key: "school", particle: "に" },
	{ key: "tea", particle: "を" },
	{ key: "today", particle: null },
]

export function buildSentenceWithMistakes(sentenceChunks, difficulty, randomNumber) {
	const selectedMistakes = selectFixSentenceMistakes(sentenceChunks, difficulty, randomNumber)
	if (selectedMistakes.length === 0) {
		return sentenceChunks.map((wordData) => ({ ...wordData }))
	}

	const mistakesByChunkIndex = new Map(
		selectedMistakes
			.filter((mistake) => mistake.kind === "chunk")
			.map((mistake) => [mistake.index, mistake]),
	)
	const sentenceMistakes = selectedMistakes.filter((mistake) => mistake.kind === "sentence")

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

function selectFixSentenceMistakes(sentenceChunks, difficulty, randomNumber) {
	const mistakeCount = MISTAKE_COUNT_BY_DIFFICULTY[difficulty] || MISTAKE_COUNT_BY_DIFFICULTY.easy
	const selectedMistakes: any[] = []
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

function buildFixSentenceMistakeCandidates(sentenceChunks, difficulty) {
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
		}))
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
				...buildWordChunk(getMistakeVocabularyKey(wordData), wordData.particle),
				key: getMistakeVocabularyKey(wordData),
				role: wordData.role,
				...(wordData.conjugation ? { conjugation: wordData.conjugation } : {}),
			}),
		}))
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
				conjugation: getMistakeConjugation(wordData),
			}),
		}))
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

function getMistakeTypesForDifficulty(difficulty) {
	const typesByDifficulty = {
		easy: new Set(["particle", "word", "conjugation", "word-order"]),
		medium: new Set(["particle", "word", "conjugation", "word-order", "extra-word"]),
		hard: new Set(["particle", "word", "conjugation", "word-order", "extra-word"]),
	}

	return typesByDifficulty[difficulty] || typesByDifficulty.easy
}

function buildSentenceLevelMistakeCandidates(sentenceChunks) {
	const candidates: any[] = []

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
			applySentence: (chunks) => {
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

function getMistakeRolePriority(role) {
	const priorityByRole = {
		object: 0,
		destination: 1,
		place: 2,
		agent: 3,
		companion: 4,
		weather: 5,
		subject: 6,
	}

	return priorityByRole[role] ?? 10
}

function getMistakeParticleForRole(wordData) {
	const wrongParticlesByRole = {
		subject: wordData.particle === "は" ? "が" : "は",
		object: wordData.particle === "を" ? "に" : "を",
		place: wordData.particle === "で" ? "に" : "で",
		destination: wordData.particle === "に" ? "を" : "に",
		agent: wordData.particle === "に" ? "と" : "に",
		companion: wordData.particle === "と" ? "に" : "と",
		weather: wordData.particle === "が" ? "は" : "が",
	}

	return wrongParticlesByRole[wordData.role]
}

function getMistakeVocabularyKey(wordData) {
	const wrongWordsByKey = {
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

	return wrongWordsByKey[wordData.key]
}

function getMistakeConjugation(wordData) {
	const conjugation = Array.isArray(wordData.conjugation) ? wordData.conjugation : []
	if (conjugation.length === 0) return null

	const replacementIndex = conjugation.findIndex((step) =>
		getMistakeConjugationStep(step),
	)
	if (replacementIndex === -1) return null

	return conjugation.map((step, index) =>
		index === replacementIndex ? getMistakeConjugationStep(step) : step,
	)
}

function getMistakeConjugationStep(step) {
	const type = typeof step === "string" ? step : step?.type || step?.text || ""
	const wrongTypeByType = {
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

function getExtraWordChunk(sentenceChunks) {
	const existingKeys = new Set(sentenceChunks.map((wordData) => wordData.key))
	const extraWord = EXTRA_WORDS.find((wordData) => !existingKeys.has(wordData.key))
	if (!extraWord) return null

	return {
		...buildWordChunk(extraWord.key, extraWord.particle),
		key: extraWord.key,
		role: "extra",
	}
}
