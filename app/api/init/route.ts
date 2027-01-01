import { NextResponse } from 'next/server'
import { initDatabase } from '@/lib/db/client'

export const dynamic = 'force-dynamic'

let initialized = false

export async function GET() {
    if (!initialized) {
        try {
            await initDatabase()
            initialized = true
            return NextResponse.json({
                success: true,
                message: 'Database initialized',
            })
        } catch (error) {
            console.error('Database initialization failed:', error)
            return NextResponse.json(
                { success: false, error: 'Database initialization failed' },
                { status: 500 }
            )
        }
    } else {
        return NextResponse.json({
            success: true,
            message: 'Database already initialized',
        })
    }
}
