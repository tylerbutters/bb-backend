import {
	AGENT_KEYS,
	COUNTED_OBJECTS,
	DESTINATION_KEYS,
	PATIENT_KEYS,
	PLACE_ACTIONS,
	PLACE_KEYS,
	POTENTIAL_ACTIONS,
	SUBJECT_KEYS,
} from "./frameVocabulary.js"
import {
	type CountedObject,
	type FrameAction,
	type FrameContext,
	buildSentenceCounterChunk,
	buildSentenceVerbChunk,
	buildSentenceWordChunk,
	englishDestinationText,
	englishObjectText,
	englishPlaceText,
	englishPluralObjectText,
	englishSubjectText,
	englishVerbBase,
	englishVerbText,
} from "./frameHelpers.js"

interface ReasonClauseActionParts {
	subject: string
	place: string
	action: FrameAction
	object: string
}

interface PotentialNegativePastParts {
	subject: string
	place: string
	action: FrameAction
	object: string
}

interface CountedObjectActionParts {
	subject: string
	place: string
	countedObject: CountedObject
	count: {
		number: string
		english: string
	}
}

interface CausativePassiveDestinationParts {
	subject: string
	agent: string
	destination: string
}

export const HARD_SENTENCE_FRAMES = [
	{
		id: "reason_clause_action",
		pickParts(frameContext: FrameContext) {
			return pickReasonClauseActionParts(frameContext)
		},
		pickConjugationParts(frameContext: FrameContext) {
			return pickReasonClauseActionParts(frameContext)
		},
		buildEnglish({ subject, place, action, object }: ReasonClauseActionParts) {
			return `because it rained, ${englishSubjectText(subject)} ${englishVerbText(
				action.verb,
				subject,
				"past",
			)} ${englishObjectText(object)} ${englishPlaceText(place)}`
		},
		buildJapanese({ subject, place, action, object }: ReasonClauseActionParts) {
			return [
				buildSentenceWordChunk("rain", "が", "weather"),
				buildSentenceVerbChunk("fall", ["te"], "weatherVerb"),
				buildSentenceWordChunk(subject, "は", "subject"),
				buildSentenceWordChunk(place, "で", "place"),
				buildSentenceWordChunk(object, "を", "object"),
				buildSentenceVerbChunk(action.verb, ["past"], "verb"),
			]
		},
	},
	{
		id: "potential_negative_past",
		pickParts(frameContext: FrameContext) {
			return pickPotentialNegativePastParts(frameContext)
		},
		pickConjugationParts(frameContext: FrameContext) {
			return pickPotentialNegativePastParts(frameContext)
		},
		buildEnglish({ subject, place, action, object }: PotentialNegativePastParts) {
			return `${englishSubjectText(subject)} was not able to ${englishVerbBase(
				action.verb,
			)} ${englishObjectText(object)} ${englishPlaceText(place)}`
		},
		buildJapanese({ subject, place, action, object }: PotentialNegativePastParts) {
			return [
				buildSentenceWordChunk(subject, "は", "subject"),
				buildSentenceWordChunk(place, "で", "place"),
				buildSentenceWordChunk(object, "を", "object"),
				buildSentenceVerbChunk(action.verb, ["potential", "negative", "past"], "verb"),
			]
		},
	},
	{
		id: "counted_object_action",
		pickParts(frameContext: FrameContext) {
			return pickCountedObjectActionParts(frameContext)
		},
		pickConjugationParts(frameContext: FrameContext) {
			return pickCountedObjectActionParts(frameContext)
		},
		buildEnglish({ subject, place, countedObject, count }: CountedObjectActionParts) {
			return `${englishSubjectText(subject)} bought ${count.english} ${englishPluralObjectText(
				countedObject.object,
			)} ${englishPlaceText(place)}`
		},
		buildJapanese({ subject, place, countedObject, count }: CountedObjectActionParts) {
			return [
				buildSentenceWordChunk(subject, "は", "subject"),
				buildSentenceWordChunk(place, "で", "place"),
				buildSentenceWordChunk(countedObject.object, "を", "object"),
				buildSentenceCounterChunk(countedObject.counter, count.number),
				buildSentenceVerbChunk("buy", ["past"], "verb"),
			]
		},
	},
	{
		id: "causative_passive_destination",
		pickParts(frameContext: FrameContext) {
			return pickCausativePassiveDestinationParts(frameContext)
		},
		pickConjugationParts(frameContext: FrameContext) {
			return pickCausativePassiveDestinationParts(frameContext)
		},
		buildEnglish({ subject, agent, destination }: CausativePassiveDestinationParts) {
			return `${englishSubjectText(subject)} was made to go ${englishDestinationText(
				destination,
			)} by ${englishObjectText(agent)}`
		},
		buildJapanese({ subject, agent, destination }: CausativePassiveDestinationParts) {
			return [
				buildSentenceWordChunk(subject, "は", "subject"),
				buildSentenceWordChunk(agent, "に", "agent"),
				buildSentenceWordChunk(destination, "に", "destination"),
				buildSentenceVerbChunk("go", ["causative", "passive", "past"], "verb"),
			]
		},
	},
]

function pickReasonClauseActionParts({
	pickVocabularyKey,
	pickOne,
}: FrameContext): ReasonClauseActionParts {
	const subject = pickVocabularyKey(SUBJECT_KEYS, "subject")
	const place = pickVocabularyKey(PLACE_KEYS, "place")
	const action = pickOne(PLACE_ACTIONS)
	const object = pickVocabularyKey(action.objects, "object")

	return { subject, place, action, object }
}

function pickPotentialNegativePastParts({
	pickVocabularyKey,
	pickOne,
}: FrameContext): PotentialNegativePastParts {
	const subject = pickVocabularyKey(SUBJECT_KEYS, "subject")
	const place = pickVocabularyKey(PLACE_KEYS, "place")
	const action = pickOne(POTENTIAL_ACTIONS)
	const object = pickVocabularyKey(action.objects, "object")

	return { subject, place, action, object }
}

function pickCountedObjectActionParts({
	pickVocabularyKey,
	pickOne,
}: FrameContext): CountedObjectActionParts {
	const subject = pickVocabularyKey(SUBJECT_KEYS, "subject")
	const place = pickVocabularyKey(PLACE_KEYS, "place")
	const countedObject = pickOne(COUNTED_OBJECTS)
	const count = pickOne(countedObject.counts)

	return { subject, place, countedObject, count }
}

function pickCausativePassiveDestinationParts({
	pickVocabularyKey,
	pickDifferentVocabularyKey,
}: FrameContext): CausativePassiveDestinationParts {
	const subject = pickVocabularyKey(PATIENT_KEYS, "patient")
	const agent = pickDifferentVocabularyKey(AGENT_KEYS, "agent", subject)
	const destination = pickVocabularyKey(DESTINATION_KEYS, "destination")

	return { subject, agent, destination }
}
