import type { RequestHandler } from "express"
import type { Schema } from "joi"
import { createErrorResponse } from "../errors.js"

const validationOptions = {
	abortEarly: true,
	stripUnknown: false,
}

type ValidatedRequestSource = "body" | "params" | "query"

function validate(source: ValidatedRequestSource, schema: Schema): RequestHandler {
	return (req, res, next) => {
		const { error, value } = schema.validate(req[source], validationOptions)

		if (error) {
			res.status(400).send(
				createErrorResponse(error.details[0].message, {
					code: "VALIDATION_ERROR",
					details: error.details.map((detail) => ({
						path: detail.path,
						type: detail.type,
						message: detail.message,
					})),
				}),
			)
			return
		}

		req.validated = {
			...(req.validated || {}),
			[source]: value,
		}
		next()
	}
}

export const validateBody = (schema: Schema) => validate("body", schema)
export const validateParams = (schema: Schema) => validate("params", schema)
export const validateQuery = (schema: Schema) => validate("query", schema)
