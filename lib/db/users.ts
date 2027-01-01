import { query, withTransaction } from './client'

export interface User {
    id: string
    email: string
    name: string
    role: string
    balance: number
}

export async function ensureUserTableExists() {
    const tableExists = await query(`
    SELECT EXISTS (
      SELECT FROM information_schema.tables 
      WHERE table_name = 'users'
    );
  `)

    if (tableExists.rows[0].exists) {
        await query(`
      ALTER TABLE users 
        ALTER COLUMN balance TYPE DECIMAL(16,6);
    `)

        const columnExists = await query(`
      SELECT EXISTS (
        SELECT FROM information_schema.columns 
        WHERE table_name = 'users' AND column_name = 'created_at'
      );
    `)

        if (!columnExists.rows[0].exists) {
            await query(`
        ALTER TABLE users 
          ADD COLUMN created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP;
      `)
        }

        const deletedColumnExists = await query(`
      SELECT EXISTS (
        SELECT FROM information_schema.columns 
        WHERE table_name = 'users' AND column_name = 'deleted'
      );
    `)

        if (!deletedColumnExists.rows[0].exists) {
            await query(`
        ALTER TABLE users 
          ADD COLUMN deleted BOOLEAN DEFAULT FALSE;
      `)
        }
    } else {
        await query(`
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL,
        name TEXT NOT NULL,
        role TEXT NOT NULL,
        balance DECIMAL(16,6) NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        deleted BOOLEAN DEFAULT FALSE
      );
    `)

        await query(`
      CREATE INDEX IF NOT EXISTS users_email_idx ON users(email);
    `)
    }
}

/** Strings only, trimmed and capped: user fields come from the request body. */
function text(value: unknown, max: number): string {
    return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function initBalance(): number {
    const value = Number(process.env.INIT_BALANCE || 0)
    return Number.isFinite(value) ? value : 0
}

export async function getOrCreateUser(userData: Record<string, unknown>) {
    const id = text(userData.id, 255)
    if (!id) throw new Error('Invalid user id')
    const email = text(userData.email, 320)
    const name = text(userData.name, 255) || email || id
    const role = text(userData.role, 50) || 'user'

    const result = await query(
        `
    INSERT INTO users (id, email, name, role, balance)
      VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (id) DO UPDATE
      SET email = $2, name = $3
      RETURNING *`,
        [id, email, name, role, initBalance()]
    )

    return result.rows[0]
}

export async function updateUserBalance(
    userId: string,
    cost: number
): Promise<number> {
    await ensureUserTableExists()

    if (cost > 999999.9999) {
        throw new Error('Balance exceeds maximum allowed value')
    }

    const result = await query(
        `
    UPDATE users 
      SET balance = LEAST(
        CAST($2 AS DECIMAL(16,6)),
        999999.9999
      )
      WHERE id = $1
      RETURNING balance`,
        [userId, cost]
    )

    if (result.rows.length === 0) {
        throw new Error('User not found')
    }

    return Number(result.rows[0].balance)
}

async function ensureDeletedColumnExists() {
    const deletedColumnExists = await query(`
    SELECT EXISTS (
      SELECT FROM information_schema.columns 
      WHERE table_name = 'users' AND column_name = 'deleted'
    );
  `)

    if (!deletedColumnExists.rows[0].exists) {
        await query(`
      ALTER TABLE users 
        ADD COLUMN deleted BOOLEAN DEFAULT FALSE;
    `)
    }
}

/**
 * Permanently removes a user and every row that references them (usage
 * records and image charges). Returns false when the user does not exist.
 * If the user chats again later, Open WebUI recreates them with INIT_BALANCE.
 */
export async function purgeUser(userId: string): Promise<boolean> {
    return withTransaction(async (tx) => {
        await tx('DELETE FROM user_usage_records WHERE user_id = $1', [userId])
        await tx('DELETE FROM image_charges WHERE user_id = $1', [userId])
        const result = await tx('DELETE FROM users WHERE id = $1', [userId])
        return result.rowCount > 0
    })
}

/** purgeUser() for many users in one transaction. Returns the removed IDs. */
export async function purgeUsers(userIds: string[]): Promise<string[]> {
    if (userIds.length === 0) return []
    return withTransaction(async (tx) => {
        await tx('DELETE FROM user_usage_records WHERE user_id = ANY($1)', [
            userIds,
        ])
        await tx('DELETE FROM image_charges WHERE user_id = ANY($1)', [userIds])
        const result = await tx(
            'DELETE FROM users WHERE id = ANY($1) RETURNING id',
            [userIds]
        )
        return result.rows.map((row: { id: string }) => row.id)
    })
}

/** Escapes LIKE wildcards so user input is matched literally. */
export function toLikePattern(search: string): string {
    return `%${search.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`
}

interface GetUsersOptions {
    page?: number
    pageSize?: number
    sortField?: string | null
    sortOrder?: string | null
    search?: string | null
}

export async function getUsers({
    page = 1,
    pageSize = 20,
    sortField = null,
    sortOrder = null,
    search = null,
}: GetUsersOptions = {}) {
    await ensureDeletedColumnExists()

    const offset = (page - 1) * pageSize

    let whereClause = 'deleted = FALSE'
    const queryParams: any[] = []

    if (search) {
        queryParams.push(toLikePattern(search), toLikePattern(search))
        whereClause += `
      AND (
        name ILIKE $${queryParams.length - 1} OR 
        email ILIKE $${queryParams.length}
      )`
    }

    const countResult = await query(
        `SELECT COUNT(*) FROM users WHERE ${whereClause}`,
        search ? queryParams : []
    )
    const total = parseInt(countResult.rows[0].count)

    let orderClause = 'created_at DESC'
    if (search) {
        orderClause = `
      CASE 
        WHEN name ILIKE $${queryParams.length + 1} THEN 1
        WHEN name ILIKE $${queryParams.length + 2} THEN 2
        WHEN email ILIKE $${queryParams.length + 3} THEN 3
        ELSE 4
      END`
        queryParams.push(`${search}%`, `%${search}%`, `%${search}%`)
    } else if (sortField && sortOrder) {
        const allowedFields = ['balance', 'name', 'email', 'role']
        if (allowedFields.includes(sortField)) {
            orderClause = `${sortField} ${sortOrder === 'ascend' ? 'ASC' : 'DESC'}`
        }
    }

    queryParams.push(pageSize, offset)
    const result = await query(
        `
    SELECT id, email, name, role, balance, deleted
      FROM users
      WHERE ${whereClause}
      ORDER BY ${orderClause}
      LIMIT $${queryParams.length - 1} OFFSET $${queryParams.length}`,
        queryParams
    )

    return {
        users: result.rows,
        total,
    }
}

export async function getAllUsers(includeDeleted: boolean = false) {
    const whereClause = includeDeleted
        ? ''
        : 'WHERE (deleted = FALSE OR deleted IS NULL)'

    const result = await query(`
    SELECT id, email, name, role, balance, deleted
      FROM users
      ${whereClause}
      ORDER BY created_at DESC
  `)

    return result.rows
}
