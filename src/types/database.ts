export type QueryParams = readonly unknown[]

export interface QueryResult<Row = Record<string, unknown>> {
	rowCount: number
	rows: Row[]
}

export type QueryFunction<Row = Record<string, unknown>> = (
	sql: string,
	params?: QueryParams,
) => Promise<QueryResult<Row>>

export interface DatabaseClient {
	query<Row = Record<string, unknown>>(
		sql: string,
		params?: QueryParams,
	): Promise<QueryResult<Row>>
	end(): Promise<void>
}
