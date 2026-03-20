/**
 * useVoiceTTS — Web Speech Synthesis API hook for text-to-speech output.
 *
 * Reads assistant responses aloud using the browser's built-in TTS.
 * No API key, no backend, no token cost.
 */

import { useState, useCallback, useRef, useEffect } from 'react'

export type VoiceTTSState = {
  isSpeaking: boolean
  isSupported: boolean
  speak: (text: string, onDone?: () => void) => void
  stop: () => void
}

// Strip markdown for cleaner TTS output
function stripMarkdown(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, '') // code blocks
    .replace(/`[^`]+`/g, '')        // inline code
    .replace(/\*\*([^*]+)\*\*/g, '$1') // bold
    .replace(/\*([^*]+)\*/g, '$1')  // italic
    .replace(/#{1,6}\s/g, '')       // headings
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1') // links
    .replace(/^\s*[-*+]\s/gm, '')   // list bullets
    .replace(/^\s*\d+\.\s/gm, '')   // numbered lists
    .replace(/\n{2,}/g, '. ')       // paragraph breaks
    .replace(/\n/g, ' ')
    .trim()
}

export function useVoiceTTS(): VoiceTTSState {
  const [isSpeaking, setIsSpeaking] = useState(false)
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null)

  const isSupported = typeof window !== 'undefined' && 'speechSynthesis' in window

  const stop = useCallback(() => {
    if (!isSupported) return
    window.speechSynthesis.cancel()
    setIsSpeaking(false)
  }, [isSupported])

  const speak = useCallback((text: string, onDone?: () => void) => {
    if (!isSupported || !text.trim()) return
    window.speechSynthesis.cancel()

    const cleaned = stripMarkdown(text)
    if (!cleaned) { onDone?.(); return }

    const utterance = new SpeechSynthesisUtterance(cleaned)
    utterance.lang = 'en-AU'
    utterance.rate = 1.0
    utterance.pitch = 1.0

    // Prefer a natural-sounding voice if available
    const voices = window.speechSynthesis.getVoices()
    const preferred = voices.find(v =>
      v.lang.startsWith('en') && (v.name.includes('Google') || v.name.includes('Natural') || v.name.includes('Neural'))
    ) || voices.find(v => v.lang.startsWith('en'))
    if (preferred) utterance.voice = preferred

    utterance.onstart = () => setIsSpeaking(true)
    utterance.onend = () => { setIsSpeaking(false); onDone?.() }
    utterance.onerror = () => { setIsSpeaking(false); onDone?.() }

    utteranceRef.current = utterance
    window.speechSynthesis.speak(utterance)
  }, [isSupported])

  // Stop on unmount
  useEffect(() => {
    return () => {
      window.speechSynthesis?.cancel()
    }
  }, [])

  return { isSpeaking, isSupported, speak, stop }
}
