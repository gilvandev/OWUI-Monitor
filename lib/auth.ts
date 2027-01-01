import { NextResponse } from 'next/server'

const ACCESS_TOKEN = process.env.ACCESS_TOKEN?.trim()

export function bearerToken(req: Request): string | undefined {
    return (
        req.headers
            .get('authorization')
            ?.replace(/^Bearer\s+/i, '')
            .trim() || undefined
    )
}

/**
 * Constant-time string comparison that works in both the Edge (middleware)
 * and Node runtimes. Both values are hashed first, so the comparison time
 * does not depend on where they differ or on their lengths.
 */
export async function safeEqual(
    provided: string | undefined,
    expected: string | undefined
): Promise<boolean> {
    if (!provided || !expected) return false
    const encoder = new TextEncoder()
    const [a, b] = await Promise.all([
        crypto.subtle.digest('SHA-256', encoder.encode(provided)),
        crypto.subtle.digest('SHA-256', encoder.encode(expected)),
    ])
    const x = new Uint8Array(a)
    const y = new Uint8Array(b)
    let diff = 0
    for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i]
    return diff === 0
}

export async function verifyApiToken(req: Request) {
    if (!ACCESS_TOKEN) {
        console.error('ACCESS_TOKEN is not set')
        return NextResponse.json(
            { error: 'Server configuration error' },
            { status: 500 }
        )
    }

    if (!(await safeEqual(bearerToken(req), ACCESS_TOKEN))) {
        console.log('Unauthorized access attempt')
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    return null
}
