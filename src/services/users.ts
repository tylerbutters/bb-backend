import crypto from "node:crypto"
import { db } from "../db.js"
import { HttpError } from "../errors.js"
import { hashPassword, verifyPassword } from "./password.js"
import { sendEmailChangeConfirmationEmail } from "./email.js"
import type { QueryFunction } from "../types/database.js"
import type { PublicUser, SessionUser } from "../types/user.js"

const publicUserFields = `
	id, email, plan, role, created_at AS "createdAt", updated_at AS "updatedAt"
`
const EMAIL_CHANGE_TOKEN_EXPIRES_MINUTES = 30

interface CreateUserInput {
	email: string
	password: string
}

interface UpdateUserInput {
	email?: string
	currentPassword?: string
	password?: string
}

interface RequestEmailChangeInput {
	email: string
}

interface ConfirmEmailChangeInput {
	token: string
}

interface ServiceOptions {
	query?: QueryFunction
}

interface PasswordHashRow {
	passwordHash: string
}

interface CurrentEmailRow {
	id: number
	email: string
	passwordHash?: string
}

interface PendingEmailRow {
	id: number
	pendingEmail: string
}

function normalizeEmail(email: string) {
	return email.trim().toLowerCase()
}

function adminEmailSet() {
	return new Set(
		(process.env.ADMIN_EMAILS || "")
			.split(",")
			.map((email) => email.trim().toLowerCase())
			.filter(Boolean),
	)
}

export function isAdminBootstrapEmail(email?: string | null) {
	if (!email) return false

	return adminEmailSet().has(normalizeEmail(email))
}

function createEmailInUseError() {
	return new HttpError(409, "Email is already in use.", {
		code: "EMAIL_IN_USE",
	})
}

function createSameEmailError() {
	return new HttpError(400, "New email must be different from your current email.", {
		code: "SAME_EMAIL",
	})
}

function createInvalidEmailChangeTokenError() {
	return new HttpError(400, "Invalid or expired email change link.", {
		code: "INVALID_EMAIL_CHANGE_TOKEN",
	})
}

function createToken() {
	return crypto.randomBytes(32).toString("hex")
}

function hashToken(token: string) {
	return crypto.createHash("sha256").update(token).digest("hex")
}

function createUserNotFoundError() {
	return new HttpError(404, "User not found.", {
		code: "USER_NOT_FOUND",
	})
}

export async function createUser({ email, password }: CreateUserInput) {
	const passwordHash = await hashPassword(password)
	const result = await db.query(
		`
		INSERT INTO users (email, password_hash)
		VALUES ($1, $2)
		RETURNING ${publicUserFields}
	`,
		[email, passwordHash],
	)

	return result.rows[0] as unknown as PublicUser
}

export async function applyAdminEmailBootstrap(
	user: PublicUser,
	{ query = db.query.bind(db) }: ServiceOptions = {},
) {
	if (!isAdminBootstrapEmail(user.email) || user.role === "admin") {
		return user
	}

	const result = await query(
		`
		UPDATE users
		SET role = 'admin'
		WHERE id = $1
		RETURNING ${publicUserFields}
		`,
		[user.id],
	)

	return (result.rows[0] as unknown as PublicUser | undefined) || {
		...user,
		role: "admin",
	}
}

export async function getUserIdByEmail(email: string, { query = db.query.bind(db) }: ServiceOptions = {}) {
	const normalizedEmail = normalizeEmail(email)

	const result = await query(
		`
		SELECT id
		FROM users
		WHERE email = $1
		`,
		[normalizedEmail],
	)

	if (result.rowCount === 0) {
		throw createUserNotFoundError()
	}

	return Number(result.rows[0].id)
}

function createInvalidCurrentPasswordError() {
	return new HttpError(401, "Current password is incorrect.", {
		code: "INVALID_CURRENT_PASSWORD",
	})
}

export async function updateUser(
	userId: number | string,
	{ email, currentPassword, password }: UpdateUserInput,
	{
		query = db.query.bind(db),
		hashValue = hashPassword,
		verifyValue = verifyPassword,
	}: {
		query?: QueryFunction
		hashValue?: typeof hashPassword
		verifyValue?: typeof verifyPassword
	} = {},
) {
	let passwordHash: string | null = null

	if (password) {
		const currentUserResult = await query(
			`
			SELECT password_hash AS "passwordHash"
			FROM users
			WHERE id = $1
		`,
			[userId],
		)

		if (currentUserResult.rowCount === 0) {
			throw createUserNotFoundError()
		}

		const currentUser = currentUserResult.rows[0] as unknown as PasswordHashRow
		const passwordMatches = currentPassword
			? await verifyValue(currentPassword, currentUser.passwordHash)
			: false

		if (!passwordMatches) {
			throw createInvalidCurrentPasswordError()
		}

		passwordHash = await hashValue(password)
	}

	const result = await query(
		`
		UPDATE users
		SET email = COALESCE($1, email),
			password_hash = COALESCE($2, password_hash)
		WHERE id = $3
		RETURNING ${publicUserFields}
	`,
		[email ?? null, passwordHash, userId],
	)

	if (result.rowCount === 0) {
		throw createUserNotFoundError()
	}

	return result.rows[0] as unknown as PublicUser
}

export async function deleteUser(userId: number | string) {
	const result = await db.query(
		`
		DELETE FROM users
		WHERE id = $1
		RETURNING id
	`,
		[userId],
	)

	if (result.rowCount === 0) {
		throw createUserNotFoundError()
	}
}

export async function getUserByEmailWithPassword(email: string): Promise<SessionUser | null> {
	const result = await db.query(
		`
		SELECT ${publicUserFields}, password_hash AS "passwordHash"
		FROM users
		WHERE email = $1
	`,
		[email],
	)

	return result.rows[0] ? (result.rows[0] as unknown as SessionUser) : null
}

function createEmailChangeDatabaseError(error: Error) {
	return new HttpError(500, "Email change could not be saved.", {
		code: "EMAIL_CHANGE_DATABASE_ERROR",
		cause: error,
		logMessage: error.message,
	})
}

function createEmailChangeSendError(error: Error) {
	return new HttpError(502, "Verification email could not be sent.", {
		code: "EMAIL_CHANGE_EMAIL_SEND_FAILED",
		cause: error,
		logMessage: error.message,
	})
}

function createMissingEmailChangeColumnsError(error: Error) {
	return new HttpError(500, "Email change is not configured correctly.", {
		code: "EMAIL_CHANGE_COLUMNS_MISSING",
		cause: error,
		logMessage:
			"Email change columns are missing. Run the migration for pending_email, pending_email_token_hash, pending_email_requested_at, and pending_email_expires_at.",
	})
}

function isMissingColumnError(error: unknown) {
	if (!error || typeof error !== "object") return false
	return "code" in error && error.code === "42703"
}

function isUniqueViolation(error: unknown) {
	if (!error || typeof error !== "object") return false
	return "code" in error && error.code === "23505"
}

export async function requestEmailChange(
	userId: number | string,
	{ email }: RequestEmailChangeInput,
	{
		query = db.query.bind(db),
		sendEmailChangeEmail = sendEmailChangeConfirmationEmail,
		createRawToken = createToken,
		hashRawToken = hashToken,
	}: {
		query?: QueryFunction
		sendEmailChangeEmail?: typeof sendEmailChangeConfirmationEmail
		createRawToken?: () => string
		hashRawToken?: (token: string) => string
	} = {},
) {
	const newEmail = normalizeEmail(email)

	const currentUserResult = await query(
		`
		SELECT id, email, password_hash AS "passwordHash"
		FROM users
		WHERE id = $1
		`,
		[userId],
	)

	if (currentUserResult.rowCount === 0) {
		throw createUserNotFoundError()
	}

	const currentUser = currentUserResult.rows[0] as unknown as CurrentEmailRow

	if (newEmail === normalizeEmail(currentUser.email)) {
		throw createSameEmailError()
	}

	const existingUserResult = await query(
		`
		SELECT id
		FROM users
		WHERE email = $1
		LIMIT 1
		`,
		[newEmail],
	)

	if (existingUserResult.rowCount > 0) {
		throw createEmailInUseError()
	}

	const token = createRawToken()
	const tokenHash = hashRawToken(token)
	const expiresAt = new Date(Date.now() + EMAIL_CHANGE_TOKEN_EXPIRES_MINUTES * 60 * 1000)

	await query(
		`
		UPDATE users
		SET pending_email = $1,
			pending_email_token_hash = $2,
			pending_email_requested_at = NOW(),
			pending_email_expires_at = $3
		WHERE id = $4
		`,
		[newEmail, tokenHash, expiresAt, userId],
	)

	await sendEmailChangeEmail({
		currentEmail: currentUser.email,
		newEmail,
		token,
	})

	return {
		message: "Verification email sent. Check your new email address to confirm the change.",
	}
}

export async function confirmEmailChange(
	{ token }: ConfirmEmailChangeInput,
	{ query = db.query.bind(db), hashRawToken = hashToken }: {
		query?: QueryFunction
		hashRawToken?: (token: string) => string
	} = {},
) {
	const tokenHash = hashRawToken(token)

	const pendingEmailResult = await query(
		`
		SELECT id, pending_email AS "pendingEmail"
		FROM users
		WHERE pending_email_token_hash = $1
			AND pending_email IS NOT NULL
			AND pending_email_expires_at > NOW()
		`,
		[tokenHash],
	)

	if (pendingEmailResult.rowCount === 0) {
		throw createInvalidEmailChangeTokenError()
	}

	const pendingEmailRow = pendingEmailResult.rows[0] as unknown as PendingEmailRow
	const userId = pendingEmailRow.id
	const pendingEmail = pendingEmailRow.pendingEmail

	const existingUserResult = await query(
		`
		SELECT id
		FROM users
		WHERE email = $1
			AND id <> $2
		LIMIT 1
		`,
		[pendingEmail, userId],
	)

	if (existingUserResult.rowCount > 0) {
		throw createEmailInUseError()
	}

	const result = await query(
		`
		UPDATE users
		SET email = pending_email,
			pending_email = NULL,
			pending_email_token_hash = NULL,
			pending_email_requested_at = NULL,
			pending_email_expires_at = NULL,
			updated_at = NOW()
		WHERE id = $1
		RETURNING ${publicUserFields}
		`,
		[userId],
	)

	if (result.rowCount === 0) {
		throw createUserNotFoundError()
	}

	return {
		message: "Email updated.",
			user: result.rows[0] as unknown as PublicUser,
	}
}
