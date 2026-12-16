import { readdirSync } from "node:fs"
import { spawnSync } from "node:child_process"

// Node 20 does not expand quoted test globs. Discover files explicitly so the
// same test command works on the production Node version and newer versions.
const tests = readdirSync("src", { recursive: true })
	.filter((file) => file.endsWith(".test.ts"))
	.map((file) => `src/${file}`)
	.sort()

const result = spawnSync(process.execPath, ["--import", "tsx", "--test", ...tests], {
	stdio: "inherit",
})
if (result.error) console.error(result.error)
process.exitCode = result.status ?? 1
