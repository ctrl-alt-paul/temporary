/**
 * useVoiceInput — Web Speech API hook for voice-to-text input.
 *
 * Uses the browser's built-in SpeechRecognition (Chrome/Edge).
 * Returns transcript, listening state, support flag, and controls.
 * No API key, no backend, no token cost.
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
  start: () => void
  stop: () => void
}

export function useVoiceInput(onFinalChunk?: (chunk: string) => void): VoiceInputState {
  const [isListening, setIsListening] = useState(false)
  const [interimTranscript, setInterimTranscript] = useState('')
  const [error, setError] = useState<string | null>(null)
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null)

  // Stable ref — callback changes never cause recognition to restart
  const onFinalChunkRef = useRef(onFinalChunk)
  useEffect(() => {
    onFinalChunkRef.current = onFinalChunk
  }, [onFinalChunk])

  const SpeechRecognitionAPI =
    typeof window !== 'undefined'
      ? window.SpeechRecognition || window.webkitSpeechRecognition
      : undefined

  const isSupported = !!SpeechRecognitionAPI

  const stop = useCallback(() => {
    recognitionRef.current?.stop()
  }, [])

  const start = useCallback(() => {
    if (!SpeechRecognitionAPI) {
      setError('Speech recognition is not supported in this browser. Try Chrome or Edge.')
      return
    }

    // Abort any existing session cleanly before starting a new one
    if (recognitionRef.current) {
      recognitionRef.current.abort()
      recognitionRef.current = null
    }

    setError(null)
    setInterimTranscript('')

    const recognition = new SpeechRecognitionAPI()
    recognition.continuous = false
    recognition.interimResults = false  // mobile Chrome marks every interim as isFinal — disable entirely
    recognition.lang = 'en-AU'

    recognition.onstart = () => setIsListening(true)

    // Store latest transcript in a ref — never call callback mid-recognition.
    // Mobile Chrome fires onresult multiple times with isFinal=true for every word.
    // We only deliver the result in onend, which fires exactly once.
    const latestTranscriptRef = { current: '' }

    recognition.onresult = (event) => {
      // Always take the last result — on mobile it's cumulative (full phrase so far)
      const lastResult = event.results[event.results.length - 1]
      latestTranscriptRef.current = lastResult[0].transcript.trim()
      setInterimTranscript(latestTranscriptRef.current)
    }

    recognition.onerror = (event) => {
      if (event.error === 'no-speech') return
      if (event.error === 'aborted') return
      setError(`Voice error: ${event.error}`)
      setIsListening(false)
    }

    recognition.onend = () => {
      setIsListening(false)
      setInterimTranscript('')
      // Deliver result exactly once — after recognition fully ends
      if (latestTranscriptRef.current) {
        onFinalChunkRef.current?.(latestTranscriptRef.current)
      }
    }

    recognitionRef.current = recognition
    recognition.start()
  }, [SpeechRecognitionAPI])

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      recognitionRef.current?.abort()
    }
  }, [])

  return {
    isListening,
    isSupported,
    interimTranscript,
    error,
    start,
    stop,
  }
}
