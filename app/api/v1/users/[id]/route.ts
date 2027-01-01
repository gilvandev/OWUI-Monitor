import { NextRequest, NextResponse } from 'next/server'
import { purgeUser } from '@/lib/db/users'
import { ensureSchema, query } from '@/lib/db/client'
import { verifyApiToken } from '@/lib/auth'

/** Permanently deletes the user, their usage records and image charges. */
export async function DELETE(
    req: NextRequest,
    { params }: { params: { id: string } }
) {
    const authError = await verifyApiToken(req)
    if (authError) {
        return authError
    }

    try {
        await ensureSchema()
        const removed = await purgeUser(params.id)
        if (!removed) {
            return NextResponse.json(
                { success: false, error: 'User not found' },
                { status: 404 }
            )
        }
        return NextResponse.json({ success: true })
    } catch (error) {
        console.error('Fail to delete user:', error)
        return NextResponse.json(
            { success: false, error: 'Fail to delete user' },
            { status: 500 }
        )
    }
}

/** Blocks (deleted = true) or unblocks a user. */
export async function PATCH(
    req: NextRequest,
    { params }: { params: { id: string } }
) {
    const authError = await verifyApiToken(req)
    if (authError) {
        return authError
    }

    try {
        const { deleted } = await req.json()
        if (typeof deleted !== 'boolean') {
            return NextResponse.json(
                { error: '"deleted" must be a boolean' },
                { status: 400 }
            )
        }

        const result = await query(
            `UPDATE users 
       SET deleted = $1 
       WHERE id = $2 
       RETURNING *`,
            [deleted, params.id]
        )

        if (result.rowCount === 0) {
            return NextResponse.json(
                { error: 'User not found' },
                { status: 404 }
            )
        }

        return NextResponse.json({
            success: true,
            user: result.rows[0],
        })
    } catch (error) {
        console.error('Failed to update user:', error)
        return NextResponse.json(
            { error: 'Failed to update user' },
            { status: 500 }
        )
    }
}
