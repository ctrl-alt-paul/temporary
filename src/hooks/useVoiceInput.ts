/**
 * useVoiceInput — continuous voice-to-text hook for natural speech.
 *
 * Features:
 * - Auto-restarts on pause so user can speak freely, think, continue
 * - Appends each utterance to the message (session-based accumulation)
 * - Voice formatting commands: "new line", "new paragraph", "bullet point"
 * - TTS conflict prevention: pauses mic during TTS playback
 * - Idle timeout: auto-stops after 60s of silence
 * - Graceful cleanup on unmount / tab hide / send
 * - Mobile Chrome safe: delivers result in onend only (bypasses isFinal bug)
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
      [index: number]: { transcript: string }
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

// Voice formatting commands → replacement text
const VOICE_COMMANDS: Array<{ pattern: RegExp; replacement: string }> = [
  // Mobile Chrome may merge words (newline) or split them (new line) — handle both
  { pattern: /new\s*line/gi,         replacement: '\n' },
  { pattern: /new\s*paragraph/gi,    replacement: '\n\n' },
  { pattern: /bullet\s*point/gi,     replacement: '\n• ' },
  { pattern: /full\s*stop/gi,        replacement: '.' },
  { pattern: /\bperiod\b/gi,       replacement: '.' },
  { pattern: /\bcomma\b/gi,        replacement: ',' },
  { pattern: /question\s*mark/gi,    replacement: '?' },
  { pattern: /exclamation\s*mark/gi, replacement: '!' },
]

// Words that could be the start of a multi-word command
// If a session ends with one of these, buffer it and prepend to next session
const COMMAND_PREFIXES = ['new', 'bullet', 'full', 'question', 'exclamation']

function applyVoiceCommands(text: string): string {
  let result = text
  for (const { pattern, replacement } of VOICE_COMMANDS) {
    result = result.replace(pattern, replacement)
  }
  // Only trim surrounding whitespace — preserve internal newlines from voice commands
  return result.replace(/^[^\S\n]+|[^\S\n]+$/g, '')
}

const IDLE_TIMEOUT_MS = 60_000   // auto-stop after 60s of silence
const RESTART_DELAY_MS = 150     // brief gap between sessions (avoids mobile start() errors)

export function useVoiceInput(
  onAppendText?: (text: string) => void
): VoiceInputState {
  const [isListening, setIsListening]       = useState(false)
  const [interimTranscript, setInterimTranscript] = useState('')
  const [error, setError]                   = useState<string | null>(null)
  const [isMutedForTTS, setIsMutedForTTS]   = useState(false)

  const recognitionRef   = useRef<SpeechRecognitionInstance | null>(null)
  const userStoppedRef   = useRef(false)   // true when user explicitly tapped stop
  const mutedForTTSRef   = useRef(false)   // true when paused for TTS
  const idleTimerRef     = useRef<ReturnType<typeof setTimeout> | null>(null)
  const restartTimerRef  = useRef<ReturnType<typeof setTimeout> | null>(null)
  const commandBufferRef = useRef('')       // holds trailing word(s) that may start a voice command

  // Stable callback ref
  const onAppendTextRef = useRef(onAppendText)
  useEffect(() => { onAppendTextRef.current = onAppendText }, [onAppendText])

  const SpeechRecognitionAPI =
    typeof window !== 'undefined'
      ? window.SpeechRecognition || window.webkitSpeechRecognition
      : undefined

  const isSupported = !!SpeechRecognitionAPI

  const clearIdleTimer = useCallback(() => {
    if (idleTimerRef.current) {
      clearTimeout(idleTimerRef.current)
      idleTimerRef.current = null
    }
  }, [])

  const resetIdleTimer = useCallback(() => {
    clearIdleTimer()
    idleTimerRef.current = setTimeout(() => {
      // No speech for 60s — stop completely
      userStoppedRef.current = true
      recognitionRef.current?.stop()
    }, IDLE_TIMEOUT_MS)
  }, [clearIdleTimer])

  const startSession = useCallback(() => {
    if (!SpeechRecognitionAPI) return
    if (mutedForTTSRef.current) return

    // Abort existing session cleanly
    if (recognitionRef.current) {
      recognitionRef.current.abort()
      recognitionRef.current = null
    }

    const recognition = new SpeechRecognitionAPI()
    recognition.continuous = false       // single utterance per session
    recognition.interimResults = false   // mobile Chrome marks interims as isFinal — off
    recognition.lang = 'en-AU'

    const latestTranscript = { current: '' }

    recognition.onstart = () => {
      setIsListening(true)
      setInterimTranscript('')
      resetIdleTimer()
    }

    recognition.onresult = (event) => {
      // Always take last result — mobile Chrome transcript is cumulative per session
      const lastResult = event.results[event.results.length - 1]
      latestTranscript.current = lastResult[0].transcript.trim()
      setInterimTranscript(latestTranscript.current)
      resetIdleTimer() // user is speaking — reset idle clock
    }

    recognition.onerror = (event) => {
      if (event.error === 'no-speech') return  // normal pause — will restart
      if (event.error === 'aborted') return    // we called abort() — ignore
      setError(`Voice error: ${event.error}`)
      userStoppedRef.current = true
      setIsListening(false)
    }

    recognition.onend = () => {
      // DEBUG: briefly show raw transcript so we can see what Chrome sent
      if (latestTranscript.current) {
        setInterimTranscript('[raw: ' + latestTranscript.current + ']')
        setTimeout(() => setInterimTranscript(''), 2000)
      } else {
        setInterimTranscript('')
      }
      clearIdleTimer()

      // Prepend buffered partial command from previous session (e.g. "new" waiting for "line")
      const rawText = commandBufferRef.current
        ? (commandBufferRef.current + ' ' + latestTranscript.current).trim()
        : latestTranscript.current

      commandBufferRef.current = ''

      if (rawText) {
        const words = rawText.trim().split(/\s+/)
        const lastWord = words[words.length - 1].toLowerCase()
        const mightContinue = COMMAND_PREFIXES.includes(lastWord)

        if (mightContinue) {
          // Hold the last word — it may start a command in the next session
          commandBufferRef.current = words[words.length - 1]
          const withoutLast = words.slice(0, -1).join(' ')
          if (withoutLast) {
            const processed = applyVoiceCommands(withoutLast)
            if (processed) onAppendTextRef.current?.(processed)
          }
        } else {
          const processed = applyVoiceCommands(rawText)
          if (processed) onAppendTextRef.current?.(processed)
        }
      }

      // Auto-restart unless user explicitly stopped or muted for TTS
      if (!userStoppedRef.current && !mutedForTTSRef.current) {
        restartTimerRef.current = setTimeout(() => {
          startSession()
        }, RESTART_DELAY_MS)
      } else {
        // Flush any remaining buffer on explicit stop
        if (commandBufferRef.current) {
          onAppendTextRef.current?.(commandBufferRef.current)
          commandBufferRef.current = ''
        }
        setIsListening(false)
      }
    }

    recognitionRef.current = recognition
    try {
      recognition.start()
    } catch (e) {
      // start() can throw if called too quickly — retry once after a longer delay
      restartTimerRef.current = setTimeout(() => startSession(), 300)
    }
  }, [SpeechRecognitionAPI, resetIdleTimer, clearIdleTimer])

  const start = useCallback(() => {
    if (!SpeechRecognitionAPI) {
      setError('Speech recognition is not supported in this browser. Try Chrome or Edge.')
      return
    }
    userStoppedRef.current = false
    mutedForTTSRef.current = false
    commandBufferRef.current = ''
    setError(null)
    startSession()
  }, [SpeechRecognitionAPI, startSession])

  const stop = useCallback(() => {
    userStoppedRef.current = true
    clearIdleTimer()
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current)
      restartTimerRef.current = null
    }
    recognitionRef.current?.stop()
    setIsListening(false)
    setInterimTranscript('')
  }, [clearIdleTimer])

  // Pause mic during TTS playback — resume after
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

  // Stop mic if tab goes hidden (phone lock / app switch)
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.hidden && isListening) {
        stop()
      }
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange)
  }, [isListening, stop])

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      clearIdleTimer()
      if (restartTimerRef.current) clearTimeout(restartTimerRef.current)
      recognitionRef.current?.abort()
    }
  }, [clearIdleTimer])

  return {
    isListening,
    isSupported,
    interimTranscript,
    error,
    isMutedForTTS,
    start,
    stop,
    pauseForTTS,
    resumeAfterTTS,
  }
}
