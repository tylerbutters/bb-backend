export type UserRole = "user" | "admin"
export type UserPlan = "free" | "premium"

export interface PublicUser {
	id: number
	email: string
	plan: UserPlan
	role: UserRole
	createdAt?: string | Date
	updatedAt?: string | Date
}

export interface SessionUser extends PublicUser {
	passwordHash: string
}
