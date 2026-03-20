/**
 * useVoiceInput — continuous voice-to-text hook for natural speech.
 *
 * Architecture (based on react-speech-recognition pattern):
 * - continuous: false + auto-restart via onend — the only reliable cross-platform approach
 * - Voice commands matched against full accumulated message AFTER each append (not per-session)
 *   so "new line" said as a separate utterance still gets detected
 * - Android/mobile: debounce + confidence check (mirrors react-speech-recognition)
 * - TTS conflict prevention: pauses mic during TTS playback
 * - Idle timeout: auto-stops after 60s of silence
 */

import { useState, useEffect, useRef, useCallback } from 'react'

type SpeechRecognitionInstance = {
  continuous: boolean
  interimResults: boolean
  lang: string
  onresult: ((event: SpeechRecognitionEvent) => void) | null
  onerror: ((event: SpeechRecognitionErrorEvent) => void) | null
  onend: (() => void) | null
  onstart: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}

type SpeechRecognitionEvent = {
  resultIndex: number
  results: {
    [index: number]: {
      [index: number]: { transcript: string; confidence: number }
      isFinal: boolean
      length: number
    }
    length: number
  }
}

type SpeechRecognitionErrorEvent = {
  error: string
  message?: string
}

declare global {
  interface Window {
    SpeechRecognition?: new () => SpeechRecognitionInstance
    webkitSpeechRecognition?: new () => SpeechRecognitionInstance
  }
}

export type VoiceInputState = {
  isListening: boolean
  isSupported: boolean
  interimTranscript: string
  error: string | null
  isMutedForTTS: boolean
  start: () => void
  stop: () => void
  pauseForTTS: () => void
  resumeAfterTTS: () => void
}

// Detect Android — mobile Chrome needs special handling (matches react-speech-recognition)
function isAndroid(): boolean {
  return typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent)
}

// Voice formatting commands — applied to the FULL message after each append
// so commands work even when said as separate utterances between pauses
export const VOICE_COMMANDS: Array<{ pattern: RegExp; replacement: string }> = [
  { pattern: /new\s*line/gi,          replacement: '\n' },
  { pattern: /new\s*paragraph/gi,     replacement: '\n\n' },
  { pattern: /bullet\s*point/gi,      replacement: '\n• ' },
  { pattern: /full\s*stop/gi,         replacement: '.' },
  { pattern: /\bperiod\b/gi,          replacement: '.' },
  { pattern: /\bcomma\b/gi,           replacement: ',' },
  { pattern: /question\s*mark/gi,     replacement: '?' },
  { pattern: /exclamation\s*mark/gi,  replacement: '!' },
]

export function applyVoiceCommands(text: string): string {
  let result = text
  for (const { pattern, replacement } of VOICE_COMMANDS) {
    result = result.replace(pattern, replacement)
  }
  // Trim non-newline whitespace from edges — preserve intentional newlines
  return result.replace(/^[^\S\n]+|[^\S\n]+$/g, '')
}

const IDLE_TIMEOUT_MS  = 60_000  // auto-stop after 60s of silence
const RESTART_DELAY_MS = 200     // gap between sessions — slightly longer on Android

export function useVoiceInput(
  onAppendText?: (text: string) => void
): VoiceInputState {
  const [isListening, setIsListening]             = useState(false)
  const [interimTranscript, setInterimTranscript] = useState('')
  const [error, setError]                         = useState<string | null>(null)
  const [isMutedForTTS, setIsMutedForTTS]         = useState(false)

  const recognitionRef  = useRef<SpeechRecognitionInstance | null>(null)
  const userStoppedRef  = useRef(false)
  const mutedForTTSRef  = useRef(false)
  const idleTimerRef    = useRef<ReturnType<typeof setTimeout> | null>(null)
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Debounce ref for Android (mirrors react-speech-recognition)
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const onAppendTextRef = useRef(onAppendText)
  useEffect(() => { onAppendTextRef.current = onAppendText }, [onAppendText])

  const SpeechRecognitionAPI =
    typeof window !== 'undefined'
      ? window.SpeechRecognition || window.webkitSpeechRecognition
      : undefined

  const isSupported = !!SpeechRecognitionAPI

  const clearIdleTimer = useCallback(() => {
    if (idleTimerRef.current) { clearTimeout(idleTimerRef.current); idleTimerRef.current = null }
  }, [])

  const resetIdleTimer = useCallback(() => {
    clearIdleTimer()
    idleTimerRef.current = setTimeout(() => {
      userStoppedRef.current = true
      recognitionRef.current?.stop()
    }, IDLE_TIMEOUT_MS)
  }, [clearIdleTimer])

  const startSession = useCallback(() => {
    if (!SpeechRecognitionAPI || mutedForTTSRef.current) return

    if (recognitionRef.current) {
      recognitionRef.current.abort()
      recognitionRef.current = null
    }

    const recognition = new SpeechRecognitionAPI()
    recognition.continuous = false
    recognition.interimResults = true
    recognition.lang = 'en-AU'

    const latestTranscript = { current: '' }
    const mobile = isAndroid()

    recognition.onstart = () => {
      setIsListening(true)
      setInterimTranscript('')
      resetIdleTimer()
    }

    recognition.onresult = (event) => {
      const results = event.results
      const currentIndex = event.resultIndex ?? results.length - 1

      for (let i = currentIndex; i < results.length; i++) {
        const result = results[i]
        const transcript = result[0].transcript
        const confidence = result[0].confidence

        if (result.isFinal) {
          // Android: skip results with zero confidence (duplicate/noise)
          if (mobile && confidence !== undefined && confidence <= 0) continue
          // On mobile, each isFinal result contains cumulative text — take as-is
          // On desktop, results are additive — but we take last result too (same logic works)
          latestTranscript.current = transcript.trim()
          setInterimTranscript(latestTranscript.current)
        } else {
          setInterimTranscript(transcript.trim())
        }
      }
      resetIdleTimer()
    }

    recognition.onerror = (event) => {
      if (event.error === 'no-speech') return
      if (event.error === 'aborted') return
      setError(`Voice error: ${event.error}`)
      userStoppedRef.current = true
      setIsListening(false)
    }

    recognition.onend = () => {
      setInterimTranscript('')
      clearIdleTimer()

      const deliver = () => {
        if (latestTranscript.current) {
          onAppendTextRef.current?.(latestTranscript.current)
        }
        if (!userStoppedRef.current && !mutedForTTSRef.current) {
          restartTimerRef.current = setTimeout(startSession, RESTART_DELAY_MS)
        } else {
          setIsListening(false)
        }
      }

      // Android: debounce 250ms to avoid duplicate final results (react-speech-recognition pattern)
      if (mobile) {
        if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current)
        debounceTimerRef.current = setTimeout(deliver, 250)
      } else {
        deliver()
      }
    }

    recognitionRef.current = recognition
    try {
      recognition.start()
    } catch {
      restartTimerRef.current = setTimeout(() => startSession(), 400)
    }
  }, [SpeechRecognitionAPI, resetIdleTimer, clearIdleTimer])

  const start = useCallback(() => {
    if (!SpeechRecognitionAPI) {
      setError('Speech recognition is not supported in this browser. Try Chrome or Edge.')
      return
    }
    userStoppedRef.current = false
    mutedForTTSRef.current = false
    setError(null)
    startSession()
  }, [SpeechRecognitionAPI, startSession])

  const stop = useCallback(() => {
    userStoppedRef.current = true
    clearIdleTimer()
    if (restartTimerRef.current) { clearTimeout(restartTimerRef.current); restartTimerRef.current = null }
    if (debounceTimerRef.current) { clearTimeout(debounceTimerRef.current); debounceTimerRef.current = null }
    recognitionRef.current?.stop()
    setIsListening(false)
    setInterimTranscript('')
  }, [clearIdleTimer])

  const pauseForTTS = useCallback(() => {
    if (!isListening) return
    mutedForTTSRef.current = true
    setIsMutedForTTS(true)
    recognitionRef.current?.stop()
  }, [isListening])

  const resumeAfterTTS = useCallback(() => {
    if (!mutedForTTSRef.current) return
    mutedForTTSRef.current = false
    setIsMutedForTTS(false)
    if (!userStoppedRef.current) {
      restartTimerRef.current = setTimeout(() => startSession(), RESTART_DELAY_MS)
    }
  }, [startSession])

  useEffect(() => {
    const onHide = () => { if (document.hidden && isListening) stop() }
    document.addEventListener('visibilitychange', onHide)
    return () => document.removeEventListener('visibilitychange', onHide)
  }, [isListening, stop])

  useEffect(() => {
    return () => {
      clearIdleTimer()
      if (restartTimerRef.current) clearTimeout(restartTimerRef.current)
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current)
      recognitionRef.current?.abort()
    }
  }, [clearIdleTimer])

  return { isListening, isSupported, interimTranscript, error, isMutedForTTS, start, stop, pauseForTTS, resumeAfterTTS }
}
