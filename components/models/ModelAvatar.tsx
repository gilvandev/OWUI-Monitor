'use client'

import { useState } from 'react'

const FALLBACK_SRC = '/static/favicon.png'

interface ModelAvatarProps {
    src?: string
    alt: string
    width: number
    height: number
    className?: string
}

/**
 * Model icons come from Open WebUI as relative paths, remote URLs or base64
 * data URIs. next/image rejects unknown hosts and crashed the whole models
 * page, so a plain <img> with a fallback is used instead.
 */
export default function ModelAvatar({
    src,
    alt,
    width,
    height,
    className,
}: ModelAvatarProps) {
    const [failed, setFailed] = useState(false)
    const usable =
        !failed &&
        typeof src === 'string' &&
        /^(https?:\/\/|data:image\/|\/)/i.test(src)

    return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
            src={usable ? src : FALLBACK_SRC}
            alt={alt}
            width={width}
            height={height}
            style={{ width, height }}
            className={className}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
        />
    )
}
