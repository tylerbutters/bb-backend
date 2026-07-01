export const GAME_MODES = [
	"translate",
	"conjugations",
	"fix sentence",
	"particles",
	"reorder",
] as const

export type SupportedGameMode = (typeof GAME_MODES)[number]
