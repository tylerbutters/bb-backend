import { getPromptVocabularyEntry } from "./promptData/promptVocabulary.js"
import type { ConjugationStep, SentenceChunk } from "../../types/game.js"
import type { PromptVocabularyEntry } from "./promptData/promptVocabulary.js"

type WritingSystem = "kanji" | "kana"
type VerbType = "godan" | "godan-iku" | "ichidan" | "suru" | "kuru" | "i-adjective" | "terminal"

interface VerbForm {
	text: string
	verbType: VerbType
}

const GODAN_ROWS: Record<string, string[]> = {
	く: ["か", "き", "く", "け", "こ", "いて", "いた"],
	ぐ: ["が", "ぎ", "ぐ", "げ", "ご", "いで", "いだ"],
	す: ["さ", "し", "す", "せ", "そ", "して", "した"],
	ぶ: ["ば", "び", "ぶ", "べ", "ぼ", "んで", "んだ"],
	む: ["ま", "み", "む", "め", "も", "んで", "んだ"],
	ぬ: ["な", "に", "ぬ", "ね", "の", "んで", "んだ"],
	る: ["ら", "り", "る", "れ", "ろ", "って", "った"],
	つ: ["た", "ち", "つ", "て", "と", "って", "った"],
	う: ["わ", "い", "う", "え", "お", "って", "った"],
}

const VERB_TYPES_BY_KEY: Record<string, VerbType> = {
	go: "godan-iku",
	come: "kuru",
	eat: "ichidan",
	drink: "godan",
	read: "godan",
	buy: "godan",
	study: "suru",
	watch: "ichidan",
	write: "godan",
	speak: "godan",
	listen: "godan",
	wait: "godan",
	use: "godan",
	make: "godan",
	praise: "ichidan",
	fall: "godan",
}

export function buildAcceptedJapaneseAnswerTexts(sentenceChunks: SentenceChunk[]) {
	if (!Array.isArray(sentenceChunks) || sentenceChunks.length === 0) return []

	return unique([
		buildJapaneseAnswerText(sentenceChunks, "kanji"),
		buildJapaneseAnswerText(sentenceChunks, "kana"),
	]).filter(Boolean)
}

export function buildJapaneseAnswerFeedbackText(sentenceChunks: SentenceChunk[]) {
	return buildJapaneseAnswerFeedbackParts(sentenceChunks).join(" ")
}

export function buildJapaneseAnswerFeedbackParts(
	sentenceChunks: SentenceChunk[],
	writingSystem: WritingSystem = "kanji",
) {
	if (!Array.isArray(sentenceChunks) || sentenceChunks.length === 0) return []

	return sentenceChunks.map((chunk) => chunkToText(chunk, writingSystem)).filter(Boolean)
}

export function normalizeJapaneseAnswerText(text: unknown) {
	return String(text || "")
		.normalize("NFKC")
		.trim()
		.replace(/\s+/g, "")
		.replace(/[。．.]+$/g, "")
}

function buildJapaneseAnswerText(sentenceChunks: SentenceChunk[], writingSystem: WritingSystem) {
	return sentenceChunks.map((chunk) => chunkToText(chunk, writingSystem)).join("")
}

function chunkToText(chunk: SentenceChunk, writingSystem: WritingSystem) {
	const vocabularyEntry = chunk?.key ? getPromptVocabularyEntry(chunk.key) : null
	const elementType = vocabularyEntry?.type
	const particle = chunk?.particle || ""

	switch (elementType) {
		case "verb":
			if (!vocabularyEntry) return `${wordText(chunk, writingSystem)}${particle}`
			return `${verbChunkToText(chunk, vocabularyEntry, writingSystem)}${particle}`
		case "counter":
			return `${chunk?.form?.number ?? "0"}${wordText(chunk, writingSystem)}${particle}`
		default:
			return `${wordText(chunk, writingSystem)}${particle}`
	}
}

function wordText(chunk: SentenceChunk, writingSystem: WritingSystem) {
	const key = writingSystem === "kana" ? "kana" : "kanji"
	return String(chunk?.[key] || chunk?.kanji || chunk?.kana || "")
}

function verbChunkToText(
	chunk: SentenceChunk,
	vocabularyEntry: PromptVocabularyEntry,
	writingSystem: WritingSystem,
) {
	const baseText = wordText(chunk, writingSystem)
	const verbType = (chunk.key ? VERB_TYPES_BY_KEY[chunk.key] : null) || inferVerbType(vocabularyEntry)
	const conjugationSteps = Array.isArray(chunk.conjugation) ? chunk.conjugation : []

	return conjugationSteps.reduce(
		(currentForm, step) => conjugateVerbForm(currentForm, step),
		createBaseVerbForm(baseText, verbType),
	).text
}

function createBaseVerbForm(text: string, verbType: VerbType): VerbForm {
	return {
		text,
		verbType,
	}
}

function conjugateVerbForm(form: VerbForm, step: ConjugationStep): VerbForm {
	const type = conjugationStepType(step)

	switch (type) {
		case "causative":
			return causativeForm(form)
		case "negative":
			return negativeForm(form)
		case "passive":
			return passiveForm(form)
		case "past":
			return pastForm(form)
		case "potential":
			return potentialForm(form)
		case "te":
			return teForm(form)
		default:
			return form
	}
}

function conjugationStepType(step: ConjugationStep) {
	if (typeof step === "string") return step
	if (step && typeof step === "object") return step.type || step.text || ""

	return ""
}

function causativeForm(form: VerbForm): VerbForm {
	if (form.verbType === "suru") return replaceSuruEnding(form, "させる", "ichidan")
	if (form.verbType === "kuru") return { text: "こさせる", verbType: "ichidan" }
	if (form.verbType === "ichidan") return replaceFinalText(form, "る", "させる", "ichidan")
	if (isGodan(form)) return godanStemForm(form, "a", "せる", "ichidan")

	return form
}

function negativeForm(form: VerbForm): VerbForm {
	if (form.verbType === "i-adjective") {
		return replaceFinalText(form, "い", "くない", "i-adjective")
	}
	if (form.verbType === "suru") return replaceSuruEnding(form, "しない", "i-adjective")
	if (form.verbType === "kuru") return { text: "こない", verbType: "i-adjective" }
	if (form.verbType === "ichidan") return replaceFinalText(form, "る", "ない", "i-adjective")
	if (isGodan(form)) return godanStemForm(form, "a", "ない", "i-adjective")

	return form
}

function passiveForm(form: VerbForm): VerbForm {
	if (form.verbType === "suru") return replaceSuruEnding(form, "される", "ichidan")
	if (form.verbType === "kuru") return { text: "こられる", verbType: "ichidan" }
	if (form.verbType === "ichidan") return replaceFinalText(form, "る", "られる", "ichidan")
	if (isGodan(form)) return godanStemForm(form, "a", "れる", "ichidan")

	return form
}

function pastForm(form: VerbForm): VerbForm {
	if (form.verbType === "i-adjective") {
		return replaceFinalText(form, "い", "かった", "terminal")
	}
	if (form.verbType === "suru") return replaceSuruEnding(form, "した", "terminal")
	if (form.verbType === "kuru") return { text: "きた", verbType: "terminal" }
	if (form.verbType === "ichidan") return replaceFinalText(form, "る", "た", "terminal")
	if (isGodan(form)) return godanStemForm(form, "past", "", "terminal")

	return form
}

function potentialForm(form: VerbForm): VerbForm {
	if (form.verbType === "suru") return replaceSuruEnding(form, "できる", "ichidan")
	if (form.verbType === "kuru") return { text: "こられる", verbType: "ichidan" }
	if (form.verbType === "ichidan") return replaceFinalText(form, "る", "られる", "ichidan")
	if (isGodan(form)) return godanStemForm(form, "e", "る", "ichidan")

	return form
}

function teForm(form: VerbForm): VerbForm {
	if (form.verbType === "i-adjective") {
		return replaceFinalText(form, "い", "くて", "terminal")
	}
	if (form.verbType === "suru") return replaceSuruEnding(form, "して", "terminal")
	if (form.verbType === "kuru") return { text: "きて", verbType: "terminal" }
	if (form.verbType === "ichidan") return replaceFinalText(form, "る", "て", "terminal")
	if (isGodan(form)) return godanStemForm(form, "te", "", "terminal")

	return form
}

function replaceSuruEnding(
	form: VerbForm,
	replacement: string,
	nextVerbType: VerbType,
): VerbForm {
	if (form.text.endsWith("する")) {
		return {
			text: `${form.text.slice(0, -"する".length)}${replacement}`,
			verbType: nextVerbType,
		}
	}

	return {
		text: replacement,
		verbType: nextVerbType,
	}
}

function replaceFinalText(
	form: VerbForm,
	ending: string,
	replacement: string,
	nextVerbType: VerbType,
): VerbForm {
	if (!form.text.endsWith(ending)) return form

	return {
		text: `${form.text.slice(0, -ending.length)}${replacement}`,
		verbType: nextVerbType,
	}
}

function godanStemForm(
	form: VerbForm,
	column: "a" | "e" | "te" | "past",
	suffix: string,
	nextVerbType: VerbType,
): VerbForm {
	const ending = getGodanEnding(form)
	const row = GODAN_ROWS[ending]
	if (!row) return form

	const [aStem, , , eStem, , teEnding, pastEnding] = row
	const stemText = form.text.slice(0, -ending.length)
	const nextEnding = {
		a: aStem,
		e: eStem,
		te: form.verbType === "godan-iku" ? "って" : teEnding,
		past: form.verbType === "godan-iku" ? "った" : pastEnding,
	}[column]

	if (!nextEnding) return form

	return {
		text: `${stemText}${nextEnding}${suffix}`,
		verbType: nextVerbType,
	}
}

function getGodanEnding(form: VerbForm) {
	return form.text.slice(-1)
}

function isGodan(form: VerbForm) {
	return form.verbType?.startsWith("godan")
}

function inferVerbType(vocabularyEntry: PromptVocabularyEntry): VerbType {
	const text = vocabularyEntry?.kana || vocabularyEntry?.kanji || ""
	if (text.endsWith("する")) return "suru"
	if (text === "くる") return "kuru"
	if (text.endsWith("る")) return "ichidan"

	return "godan"
}

function unique<T>(values: T[]) {
	return [...new Set(values)]
}
