/**
 * Used by the Release workflow when it is handed an exact version. npm will publish a version
 * below the current one and make it `latest`, so the workflow checks first that the version is
 * well formed and above the one in package.json.
 *
 *   node scripts/checkVersion.ts <current> <wanted>   prints the version to release, or exits 1
 */
import { fileURLToPath } from 'node:url'

const IDENTIFIER = '(?:0|[1-9]\\d*|\\d*[a-zA-Z-][0-9a-zA-Z-]*)'
const VERSION = new RegExp(`^(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)(?:-(${IDENTIFIER}(?:\\.${IDENTIFIER})*))?$`)

interface Version { core: number[], pre: string[] }

function parse (text: string): Version {
  const match = VERSION.exec(text)
  if (match === null) throw new Error(`"${text}" is not a version — expected MAJOR.MINOR.PATCH, optionally with -prerelease, like 1.2.0 or 1.2.0-beta.0`)
  return { core: [Number(match[1]), Number(match[2]), Number(match[3])], pre: match[4]?.split('.') ?? [] }
}

const numeric = (identifier: string): boolean => /^\d+$/.test(identifier)

function compareIdentifiers (a: string, b: string): number {
  if (numeric(a) && numeric(b)) return Number(a) - Number(b)
  if (numeric(a) !== numeric(b)) return numeric(a) ? -1 : 1
  return a < b ? -1 : a > b ? 1 : 0
}

/** Semver precedence: core numbers first; a prerelease sorts below its release. */
function compare (a: Version, b: Version): number {
  for (let i = 0; i < 3; i++) if (a.core[i] !== b.core[i]) return a.core[i] - b.core[i]
  if (a.pre.length === 0 || b.pre.length === 0) return b.pre.length - a.pre.length
  for (let i = 0; i < Math.min(a.pre.length, b.pre.length); i++) {
    const order = compareIdentifiers(a.pre[i], b.pre[i])
    if (order !== 0) return order
  }
  return a.pre.length - b.pre.length
}

/** The version to release, without a leading v; throws unless it is above `current`. */
export function checkVersion (current: string, wanted: string): string {
  const version = wanted.replace(/^v/, '')
  if (compare(parse(version), parse(current)) <= 0) {
    throw new Error(`version ${version} is not above the current ${current} — pass a higher one, or leave version empty and pick a bump`)
  }
  return version
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    console.log(checkVersion(process.argv[2] ?? '', process.argv[3] ?? ''))
  } catch (error) {
    console.error((error as Error).message)
    process.exit(1)
  }
}
