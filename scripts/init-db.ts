import { ensureTablesExist, pool } from '../lib/db/client'

async function init() {
    try {
        await ensureTablesExist()
        console.log('Database initialized successfully')
        await pool.end()
    } catch (error) {
        console.error('Database initialization failed:', error)
        process.exit(1)
    }
}

init()
