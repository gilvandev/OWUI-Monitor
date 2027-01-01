import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { bearerToken, safeEqual } from '@/lib/auth'

const API_KEY = process.env.API_KEY?.trim()
const ACCESS_TOKEN = process.env.ACCESS_TOKEN?.trim()

const FILTER_ROUTES = ['/api/v1/inlet', '/api/v1/outlet']

function isFilterRoute(pathname: string): boolean {
    return FILTER_ROUTES.some(
        (route) => pathname === route || pathname.startsWith(`${route}/`)
    )
}

export async function middleware(request: NextRequest) {
    const { pathname } = request.nextUrl

    // Every /api/v1 route requires a key: API_KEY for the filter routes,
    // ACCESS_TOKEN for everything else. Route handlers check ACCESS_TOKEN
    // again, so a mistake here cannot expose a dashboard route.
    if (pathname.startsWith('/api/v1/') || pathname === '/api/v1') {
        const token = isFilterRoute(pathname) ? API_KEY : ACCESS_TOKEN

        if (!token) {
            console.error('API Key or Access Token is not set')
            return NextResponse.json(
                { error: 'Server configuration error' },
                { status: 500 }
            )
        }

        if (!(await safeEqual(bearerToken(request), token))) {
            console.log('Invalid API key or token')
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
        }

        return NextResponse.next()
    }

    if (!pathname.startsWith('/api/')) {
        if (!ACCESS_TOKEN) {
            console.error('ACCESS_TOKEN is not set')
            return NextResponse.json(
                { error: 'Server configuration error' },
                { status: 500 }
            )
        }

        if (pathname === '/token') {
            return NextResponse.next()
        }

        const response = NextResponse.next()
        response.headers.set(
            'Cache-Control',
            'no-store, no-cache, must-revalidate, proxy-revalidate'
        )
        response.headers.set('Pragma', 'no-cache')
        response.headers.set('Expires', '0')

        return response
    }

    return NextResponse.next()
}

export const config = {
    matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
}
