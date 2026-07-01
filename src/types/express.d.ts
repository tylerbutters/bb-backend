import type { PublicUser } from "./user.js"

declare global {
	namespace Express {
		interface Request {
			currentUser?: PublicUser
			requestId?: string
			sessionToken?: string | null
			validated: {
				body: any
				params: any
				query: any
			}
		}
	}
}

export {}
