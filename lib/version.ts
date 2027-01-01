export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION || '0.0.1'

export const GITHUB_REPO = 'gilvandev/OWUI-Monitor'
export const GITHUB_URL = `https://github.com/${GITHUB_REPO}`
export const RELEASES_URL = `${GITHUB_URL}/releases/latest`
export const LATEST_RELEASE_API = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`

function parseVersion(version: string): number[] {
    return version
        .replace(/^v/i, '')
        .split(/[.-]/)
        .slice(0, 3)
        .map((part) => parseInt(part, 10) || 0)
}

/** True when `latest` is a higher semantic version than `current`. */
export function isNewerVersion(latest: string, current: string): boolean {
    const a = parseVersion(latest)
    const b = parseVersion(current)
    for (let i = 0; i < 3; i++) {
        if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0)
    }
    return false
}

/** Tag of the latest GitHub release, or null when none is published. */
export async function fetchLatestVersion(): Promise<string | null> {
    const response = await fetch(LATEST_RELEASE_API, {
        headers: { Accept: 'application/vnd.github+json' },
    })
    if (!response.ok) return null
    const data = await response.json()
    return typeof data.tag_name === 'string' ? data.tag_name : null
}
