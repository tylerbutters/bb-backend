export interface QueryResult {
	rowCount: number
	rows: any[]
}

export interface DatabaseClient {
	query(sql: string, params?: readonly unknown[]): Promise<QueryResult>
	end(): Promise<void>
}
