/** What a call hands to process.emitWarning, which Node prints to stderr. */
export function warned (call: () => void): unknown[] {
  const emit = process.emitWarning
  const got: unknown[] = []
  process.emitWarning = ((warning: unknown) => { got.push(warning) }) as typeof process.emitWarning
  try {
    call()
  } finally {
    process.emitWarning = emit
  }
  return got
}
