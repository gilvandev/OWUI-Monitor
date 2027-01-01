'use client'

import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { findLanguage } from '@/lib/languages'

export default function HtmlLangWrapper() {
    const { i18n } = useTranslation()

    useEffect(() => {
        document.documentElement.lang = findLanguage(i18n.language).html
    }, [i18n.language])

    return null
}
