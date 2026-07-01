declare namespace Express {
	interface Request {
		currentUser?: any
		requestId?: string
		sessionToken?: string | null
		validated: {
			body: any
			params: any
			query: any
		}
	}
}
