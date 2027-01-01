import { NextResponse } from 'next/server'

/** An error whose message is safe to return to the caller. */
export class PublicError extends Error {
    constructor(
        message: string,
        readonly status = 400,
        readonly type = 'BAD_REQUEST'
    ) {
        super(message)
        this.name = 'PublicError'
    }
}

/**
 * Logs the full error server-side and returns only safe details: database
 * and other internal messages are replaced by a generic text.
 */
export function errorResponse(
    context: string,
    error: unknown,
    fallback = 'Internal server error'
) {
    console.error(`${context}:`, error)
    if (error instanceof PublicError) {
        return NextResponse.json(
            { success: false, error: error.message, error_type: error.type },
            { status: error.status }
        )
    }
    if (error instanceof SyntaxError) {
        return NextResponse.json(
            {
                success: false,
                error: 'Invalid JSON body',
                error_type: 'BAD_REQUEST',
            },
            { status: 400 }
        )
    }
    return NextResponse.json(
        { success: false, error: fallback, error_type: 'INTERNAL_ERROR' },
        { status: 500 }
    )
}
