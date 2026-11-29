// What a record of secrets rejects with when there is none: unlike one that cannot be read, it holds nothing to lose.
const MISSING = 'MissingSecretError'

export const missingSecret = (name: string): Error => Object.assign(new Error(`There is no secret ${name}`), { name: MISSING })

export const isMissingSecret = (error: unknown): boolean => error instanceof Error && error.name === MISSING
