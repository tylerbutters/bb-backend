import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { spawnSync } from "node:child_process"
import { it } from "node:test"

it("keeps the active application import graph free of Postgres", () => {
 const visited = new Set<string>()
 function visit(path: string) {
  if (visited.has(path)) return
  visited.add(path)
  const source = readFileSync(path, "utf8").replace(/^\s*\/\/.*$/gm, "")
  // Type-only references do not execute a module or initialize its database pool.
  const imports = source.matchAll(/^import (?!type\b)(?:[\s\S]*? from )?["']([^"']+)["']/gm)
  for (const [, specifier] of imports) {
   assert.notEqual(specifier, "pg", `Postgres is reachable through ${path}`)
   if (specifier.startsWith(".")) {
    const dependency = resolve(dirname(path), specifier.replace(/\.js$/, ".ts"))
    assert.ok(!dependency.endsWith("/db.ts"), `Database initialization is reachable through ${path}`)
    visit(dependency)
   }
  }
 }
 visit(fileURLToPath(new URL("./app.ts", import.meta.url)))
})

it("makes the legacy migration command safe with a deleted database", () => {
	const result = spawnSync(process.execPath, ["--import", "tsx", "scripts/migrate.ts"], {
		cwd: fileURLToPath(new URL("../", import.meta.url)),
		env: { ...process.env, DATABASE_URL: "postgres://invalid:invalid@deleted-database.invalid/bb" },
		encoding: "utf8",
		timeout: 5000,
	})
	assert.equal(result.status, 0, result.stderr)
	assert.match(result.stdout, /Database migrations are disabled/)
})

it("loads the app without an AI key or a reachable database", () => {
	const result = spawnSync(process.execPath, [
		"--import", "tsx", "--input-type=module", "-e",
		'await import("./src/app.ts"); console.log("Application loaded")',
	], {
		cwd: fileURLToPath(new URL("../", import.meta.url)),
		env: {
			...process.env,
			OPENAI_API_KEY: "",
			DATABASE_URL: "postgres://invalid:invalid@deleted-database.invalid/bb",
		},
		encoding: "utf8",
		timeout: 5000,
	})
	assert.equal(result.status, 0, result.stderr)
	assert.match(result.stdout, /Application loaded/)
})
