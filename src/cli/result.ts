export interface Result {
  out: string[]
  err: string[]
  code: number
}

export const ok = (...out: string[]): Result => ({ out, err: [], code: 0 })
export const fail = (...err: string[]): Result => ({ out: [], err, code: 1 })
