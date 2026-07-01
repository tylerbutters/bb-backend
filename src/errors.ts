import type { ErrorRequestHandler, Request, RequestHandler } from "express"

interface HttpErrorOptions {
	code?: string
	cause?: unknown
	details?: unknown
	logMessage?: string
}

export class HttpError extends Error {
	status: number
	code?: string
	details?: unknown
	logMessage?: string

	constructor(status: number, message: string, { code, cause, details, logMessage }: HttpErrorOptions = {}) {
		super(message)
		this.name = "HttpError"
		this.status = status
		this.code = code
		this.cause = cause
		this.details = details
		this.logMessage = logMessage
	}
}

export function asyncHandler(handler: RequestHandler): RequestHandler {
	return (req, res, next) => {
		Promise.resolve(handler(req, res, next)).catch(next)
	}
}

interface ErrorResponseOptions {
	code?: string
	details?: unknown
}

interface ErrorResponse {
	error: {
		message: string
		code?: string
		details?: unknown
	}
}

export function createErrorResponse(message: string, { code, details }: ErrorResponseOptions = {}): ErrorResponse {
	const response: ErrorResponse = {
		error: {
			message,
		},
	}

	if (code) response.error.code = code
	if (details) response.error.details = details

	return response
}

function getErrorMessage(error: unknown) {
	return error instanceof Error ? error.message : String(error)
}

interface RequestBodySyntaxError extends SyntaxError {
	status?: number
	body?: unknown
}

interface KnownRequestError {
	type?: string
	code?: string
	logMessage?: string
	message?: string
	cause?: unknown
}

function isKnownRequestError(error: unknown): error is KnownRequestError {
	return Boolean(error && typeof error === "object")
}

function logServerError(error: unknown, req?: Request) {
	const requestLabel = req ? `${req.method} ${req.originalUrl}` : "request"
	const requestId = req?.requestId ? ` [api:${req.requestId}]` : ""
	const knownError = isKnownRequestError(error) ? error : null
	const message = knownError?.logMessage || knownError?.message || "Unhandled request error"

	console.error(`Unhandled ${requestLabel}${requestId}: ${message}`)

	if (knownError?.cause) {
		console.error(knownError.cause)
		return
	}

	console.error(error)
}

export const errorHandler: ErrorRequestHandler = (error, req, res, next) => {
	if (res.headersSent) {
		next(error)
		return
	}

	const syntaxError = error as RequestBodySyntaxError
	if (error instanceof SyntaxError && syntaxError.status === 400 && "body" in syntaxError) {
		res.status(400).send(
			createErrorResponse("Request body must be valid JSON.", {
				code: "INVALID_JSON",
			}),
		)
		return
	}

	const knownError = isKnownRequestError(error) ? error : null

	if (knownError?.type === "entity.too.large") {
		res.status(413).send(
			createErrorResponse("Request body is too large.", {
				code: "REQUEST_BODY_TOO_LARGE",
			}),
		)
		return
	}

	if (knownError?.code === "23505") {
		res.status(409).send(
			createErrorResponse("A user with that email already exists.", {
				code: "DUPLICATE_USER_EMAIL",
			}),
		)
		return
	}

	if (knownError?.code && ["23502", "23514", "22P02"].includes(knownError.code)) {
		res.status(400).send(
			createErrorResponse("Request contains invalid data.", {
				code: "INVALID_REQUEST_DATA",
			}),
		)
		return
	}

	if (error instanceof HttpError) {
		if (error.status >= 500) {
			logServerError(error, req)
		}

		res.status(error.status).send(
			createErrorResponse(error.message, {
				code: error.code,
				details: error.details,
			}),
		)
		return
	}

	logServerError(error, req)

	res.status(500).send(
		createErrorResponse("Internal server error.", {
			code: "INTERNAL_SERVER_ERROR",
		}),
	)
}
