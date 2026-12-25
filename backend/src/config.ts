import { z } from 'zod'

const flag = z.enum(['true', 'false']).default('false').transform((v) => v === 'true')
const optional = <T extends z.ZodType>(type: T) =>
  z.preprocess((v) => (v === '' ? undefined : v), type.optional())

const schema = z.object({
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  PORT: z.coerce.number().int().min(0).max(65535).default(3000),
  SESSION_HOURS: z.coerce.number().positive().max(720).default(12),
  COOKIE_SECURE: flag,
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  ADMIN_EMAIL: optional(z.email().max(254).toLowerCase()),
  ADMIN_PASSWORD: optional(z.string().min(12, 'ADMIN_PASSWORD needs at least 12 characters').max(200)),
})

export type Config = z.infer<typeof schema>

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const result = schema.safeParse(env)
  if (!result.success) {
    // Name the settings that are wrong, but never print their values.
    const problems = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`)
    throw new Error(`Check your settings.\n${problems.join('\n')}`)
  }
  return result.data
}
