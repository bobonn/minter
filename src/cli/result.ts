export interface Result {
  out: string[]
  err: string[]
  code: number
}

export const ok = (...out: string[]): Result => ({ out, err: [], code: 0 })
export const fail = (...err: string[]): Result => ({ out: [], err, code: 1 })

/** Characters that steer a terminal rather than print: those below space but tab and line feed, DEL, and C1. */
const STEERING = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g

const escaped = (line: string): string =>
  line.replace(STEERING, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`)

/**
 * The result as it may reach a terminal: what a file name, a key or an argument carries that would
 * steer it is shown as its escape instead, \u001b for ESC. In JSON that escape is the same
 * character, so the document reads back unchanged.
 */
export const shownSafely = (result: Result): Result =>
  ({ ...result, out: result.out.map(escaped), err: result.err.map(escaped) })
