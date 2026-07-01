import { getPromptVocabularyEntry } from "../promptData/promptVocabulary.js"
import { buildConjugatedWordChunk, buildWordChunk } from "../promptData/wordChunks.js"
import type {
	ConjugationStep,
	GameDifficulty,
	RandomNumberGenerator,
	SentenceChunk,
} from "../../../types/game.js"

const DIFFICULTY_ORDER: GameDifficulty[] = ["easy", "medium", "hard"]

export interface FrameAction {
	verb: string
	objects: string[]
}

export interface CountedObject {
	object: string
	counter: string
	counts: Array<{
		number: string
		english: string
	}>
}

export interface FrameContext {
	difficulty: GameDifficulty
	randomNumber: RandomNumberGenerator
	pickOne<T>(items: readonly T[]): T
	pickVocabularyKey(keys: readonly string[], role: string): string
	pickDifferentVocabularyKey(keys: readonly string[], role: string, excludedKey: string): string
}

export function createFrameContext({
	difficulty,
	randomNumber,
}: {
	difficulty: GameDifficulty
	randomNumber: RandomNumberGenerator
}): FrameContext {
	return {
		difficulty,
		randomNumber,
		pickOne: (items) => pick(items, randomNumber),
		pickVocabularyKey: (keys, role) => pickVocabularyKey(keys, role, difficulty, randomNumber),
		pickDifferentVocabularyKey: (keys, role, excludedKey) =>
			pickDifferentVocabularyKey(keys, role, difficulty, randomNumber, excludedKey),
	}
}

export function pick<T>(items: readonly T[], randomNumber: RandomNumberGenerator): T {
	if (!Array.isArray(items) || items.length === 0) {
		throw new Error("Cannot pick from an empty prompt list.")
	}

	// randomNumber is injectable so tests can cover every frame and branch deterministically.
	const index = Math.min(items.length - 1, Math.floor(randomNumber() * items.length))

	return items[index]
}

function pickVocabularyKey(
	keys: readonly string[],
	role: string,
	difficulty: GameDifficulty,
	randomNumber: RandomNumberGenerator,
) {
	return pick(
		keys.filter((key) => vocabularyEntryMatchesRoleAndDifficulty(key, role, difficulty)),
		randomNumber,
	)
}

function pickDifferentVocabularyKey(
	keys: readonly string[],
	role: string,
	difficulty: GameDifficulty,
	randomNumber: RandomNumberGenerator,
	excludedKey: string,
) {
	const options = keys.filter(
		(key) => key !== excludedKey && vocabularyEntryMatchesRoleAndDifficulty(key, role, difficulty),
	)

	return pick(options, randomNumber)
}

function vocabularyEntryMatchesRoleAndDifficulty(
	key: string,
	role: string,
	difficulty: GameDifficulty,
) {
	const vocabularyEntry = getPromptVocabularyEntry(key)
	const roles = role === "describedSubject" ? ["object", "place", "destination"] : [role]

	return (
		roles.some((allowedRole) => vocabularyEntry.roles.includes(allowedRole)) &&
		DIFFICULTY_ORDER.indexOf(vocabularyEntry.difficulty) <= DIFFICULTY_ORDER.indexOf(difficulty)
	)
}

// key and role are internal metadata used by prompt transforms and tests.
// removeInternalChunkMetadata removes them before these chunks are sent to the client.
export function buildSentenceWordChunk(
	key: string,
	particle: string | null,
	role: string,
): SentenceChunk {
	return {
		key,
		role,
		...buildWordChunk(key, particle),
	}
}

export function buildSentenceVerbChunk(
	key: string,
	conjugation: ConjugationStep[],
	role: string,
): SentenceChunk {
	return {
		key,
		role,
		...(conjugation?.length
			? buildConjugatedWordChunk(key, null, conjugation)
			: buildWordChunk(key)),
	}
}

export function buildSentenceCounterChunk(key: string, number: string): SentenceChunk {
	return {
		key,
		role: "counter",
		...buildWordChunk(key, null, {
			form: {
				number,
			},
		}),
	}
}

export function englishSubjectText(key: string) {
	return getPromptVocabularyEntry(key).english.subject
}

export function englishDescribedSubjectText(key: string) {
	return getPromptVocabularyEntry(key).english.subject
}

export function englishObjectText(key: string) {
	return getPromptVocabularyEntry(key).english.object
}

export function englishPluralObjectText(key: string) {
	return getPromptVocabularyEntry(key).english.plural
}

export function englishAdjectiveText(key: string) {
	return getPromptVocabularyEntry(key).english.predicate
}

export function englishAdverbText(key: string) {
	return getPromptVocabularyEntry(key).english.adverb
}

export function englishPlaceText(key: string) {
	return getPromptVocabularyEntry(key).english.place
}

export function englishDestinationText(key: string) {
	return getPromptVocabularyEntry(key).english.destination
}

export function englishVerbBase(key: string) {
	return getPromptVocabularyEntry(key).english.base
}

export function englishVerbText(key: string, subjectKey: string, tense: string) {
	// These English forms are only for the user-facing prompt. Japanese inflection is
	// represented separately by the conjugation array on buildSentenceVerbChunk.
	const verb = getPromptVocabularyEntry(key).english
	if (tense === "past") return verb.past
	if (tense === "negative") {
		return `${usesThirdPersonSingular(subjectKey) ? "does" : "do"} not ${verb.base}`
	}

	return usesThirdPersonSingular(subjectKey) ? verb.present3 : verb.base
}

function usesThirdPersonSingular(key: string) {
	return Boolean(getPromptVocabularyEntry(key).thirdPersonSingular)
}

export function tenseToConjugation(tense: string): ConjugationStep[] {
	if (tense === "past") return ["past"]
	if (tense === "negative") return ["negative"]

	return []
}

export function formatEnglishPrompt(text: string) {
	const trimmedText = text.trim()

	return `${trimmedText.charAt(0).toUpperCase()}${trimmedText.slice(1)}.`
}
