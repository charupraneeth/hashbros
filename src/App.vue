<script setup lang="ts">
import { ref, onMounted, onUnmounted, nextTick } from 'vue'

interface Message {
  role: 'user' | 'assistant' | 'system'
  content: string
}

const isRecording = ref(false)
const isThinking = ref(false)
const isPlaying = ref(false)
const conversationHistory = ref<Message[]>([])
const messagesContainer = ref<HTMLElement | null>(null)

// Use relative path in production for same-origin (CORS-free) requests
// In development, use localhost worker URL
const WORKER_URL = import.meta.env.VITE_WORKER_URL || ''

let mediaRecorder: MediaRecorder | null = null
let audioChunks: Blob[] = []

const scrollToBottom = () => {
  nextTick(() => {
    if (messagesContainer.value) {
      messagesContainer.value.scrollTop = messagesContainer.value.scrollHeight
    }
  })
}

const speakResponse = async (text: string) => {
  try {
    isPlaying.value = true

    const response = await fetch(`${WORKER_URL}/api/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    })

    if (!response.ok) throw new Error('TTS request failed')

    const blob = await response.blob()
    const audioUrl = URL.createObjectURL(blob)
    const audioElement = new Audio(audioUrl)

    audioElement.onended = () => {
      isPlaying.value = false
      URL.revokeObjectURL(audioUrl)
    }

    await audioElement.play()
  } catch (err) {
    console.error('❌ TTS Error:', err)
    isPlaying.value = false
  }
}

const handleTranscription = async (audioBlob: Blob) => {
  isThinking.value = true

  try {
    // Step 1: Transcribe audio
    const formData = new FormData()
    formData.append('file', audioBlob, 'recording.webm')

    const transcribeResponse = await fetch(`${WORKER_URL}/api/transcribe`, {
      method: 'POST',
      body: formData,
    })

    if (!transcribeResponse.ok) throw new Error('Transcription failed')

    const { text: userMessage } = await transcribeResponse.json()
    console.log('📝 Transcription:', userMessage)

    // Add user message to history
    conversationHistory.value.push({ role: 'user', content: userMessage })
    scrollToBottom()

    // Step 2: Get AI response
    const chatResponse = await fetch(`${WORKER_URL}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: conversationHistory.value }),
    })

    if (!chatResponse.ok) throw new Error('Chat request failed')

    const { response: aiResponse } = await chatResponse.json()

    // Add assistant response to history
    conversationHistory.value.push({ role: 'assistant', content: aiResponse })
    scrollToBottom()
    console.log('🤖 AI Response:', aiResponse)

    // Step 3: Speak response
    await speakResponse(aiResponse)
  } catch (err) {
    console.error('❌ Error:', err)
    conversationHistory.value.push({ role: 'assistant', content: 'Sorry, I encountered an error.' })
  } finally {
    isThinking.value = false
  }
}

const startRecording = async () => {
  if (isRecording.value || isThinking.value || isPlaying.value) return

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    mediaRecorder = new MediaRecorder(stream, { mimeType: 'audio/webm' })
    audioChunks = []

    mediaRecorder.ondataavailable = (event) => {
      if (event.data.size > 0) audioChunks.push(event.data)
    }

    mediaRecorder.onstop = () => {
      const audioBlob = new Blob(audioChunks, { type: 'audio/webm' })
      // Auto-trigger transcription
      handleTranscription(audioBlob)

      // Stop all tracks
      stream.getTracks().forEach((track) => track.stop())
    }

    mediaRecorder.start()
    isRecording.value = true
    console.log('🔴 Recording started...')
  } catch (err) {
    console.error('❌ Error accessing microphone:', err)
    alert('Could not access microphone.')
  }
}

const stopRecording = () => {
  if (!isRecording.value || !mediaRecorder) return

  if (mediaRecorder.state !== 'inactive') {
    mediaRecorder.stop()
  }
  isRecording.value = false
  console.log('⏹️ Recording stopped')
}

// Keyboard shortcuts
const handleKeyDown = (e: KeyboardEvent) => {
  if (e.code === 'Space' && !e.repeat && !isRecording.value) {
    e.preventDefault() // Prevent scrolling
    startRecording()
  }
}

const handleKeyUp = (e: KeyboardEvent) => {
  if (e.code === 'Space' && isRecording.value) {
    e.preventDefault()
    stopRecording()
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleKeyDown)
  window.addEventListener('keyup', handleKeyUp)
})

onUnmounted(() => {
  window.removeEventListener('keydown', handleKeyDown)
  window.removeEventListener('keyup', handleKeyUp)
})

const clearHistory = () => {
  conversationHistory.value = []
}
</script>

<template>
  <div class="container">
    <header>Hashbros</header>

    <div class="chat-window" ref="messagesContainer">
      <div v-if="conversationHistory.length === 0" class="empty-state">
        <p>Press and hold <strong>Spacebar</strong> to talk</p>
        <p class="sub-text">or click the mic button below</p>
      </div>

      <div v-for="(msg, index) in conversationHistory" :key="index" :class="['message', msg.role]">
        <div class="message-content">{{ msg.content }}</div>
      </div>

      <div v-if="isThinking" class="message assistant thinking">
        <div class="dots"><span>.</span><span>.</span><span>.</span></div>
      </div>
    </div>

    <div class="controls">
      <div class="status-text">
        <span v-if="isThinking">Thinking...</span>
        <span v-else-if="isPlaying">Speaking...</span>
        <span v-else-if="isRecording">Listening...</span>
        <span v-else>Ready</span>
      </div>

      <button
        class="mic-button"
        :class="{ recording: isRecording, processing: isThinking || isPlaying }"
        @mousedown="startRecording"
        @mouseup="stopRecording"
        @mouseleave="stopRecording"
        @touchstart.prevent="startRecording"
        @touchend.prevent="stopRecording"
      >
        <div class="mic-icon">🎤</div>
      </button>

      <button v-if="conversationHistory.length > 0" @click="clearHistory" class="clear-btn">
        Clear Chat
      </button>
    </div>
  </div>
</template>

<style scoped>
.container {
  display: flex;
  flex-direction: column;
  height: 90vh; /* Not full height to allow for some padding if embedded */
  max-width: 600px;
  margin: 0 auto;
  font-family: 'Inter', sans-serif;
  background-color: white;
}

header {
  font-size: 24px;
  font-weight: 800;
  padding: 20px;
  text-align: center;
  border-bottom: 1px solid #eee;
  color: #333;
}

.chat-window {
  flex: 1;
  overflow-y: auto;
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 15px;
}

.empty-state {
  text-align: center;
  color: #888;
  margin-top: 100px;
  font-size: 1.2rem;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sub-text {
  font-size: 0.9rem;
  opacity: 0.7;
}

.message {
  display: flex;
  max-width: 80%;
}

.message.user {
  align-self: flex-end;
}

.message.user .message-content {
  background-color: #007aff;
  color: white;
  border-radius: 18px 18px 0 18px;
}

.message.assistant {
  align-self: flex-start;
}

.message.assistant .message-content {
  background-color: #f0f0f0;
  color: #333;
  border-radius: 18px 18px 18px 0;
}

.message-content {
  padding: 12px 18px;
  line-height: 1.5;
  font-size: 1rem;
}

.controls {
  padding: 20px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 15px;
  background-color: white;
  border-top: 1px solid #eee;
}

.status-text {
  height: 20px;
  font-size: 0.9rem;
  color: #666;
  font-weight: 500;
}

.mic-button {
  width: 80px;
  height: 80px;
  border-radius: 50%;
  background-color: #f0f0f0;
  border: none;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
  outline: none;
  -webkit-tap-highlight-color: transparent;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1);
}

.mic-icon {
  font-size: 32px;
}

.mic-button:active,
.mic-button.recording {
  background-color: #ff3b30;
  transform: scale(1.1);
  box-shadow: 0 0 20px rgba(255, 59, 48, 0.4);
  color: white;
}

.mic-button.processing {
  opacity: 0.6;
  cursor: not-allowed;
  transform: scale(0.9);
}

.clear-btn {
  font-size: 0.8rem;
  color: #999;
  background: none;
  border: none;
  cursor: pointer;
  padding: 5px 10px;
  border-radius: 15px;
}
.clear-btn:hover {
  background-color: #f9f9f9;
  color: #666;
}

@keyframes pulse {
  0% {
    transform: scale(1);
    box-shadow: 0 0 0 0 rgba(255, 59, 48, 0.7);
  }
  70% {
    transform: scale(1.1);
    box-shadow: 0 0 0 10px rgba(255, 59, 48, 0);
  }
  100% {
    transform: scale(1);
    box-shadow: 0 0 0 0 rgba(255, 59, 48, 0);
  }
}

.mic-button.recording {
  animation: pulse 1.5s infinite;
}

.thinking .dots {
  display: flex;
  gap: 4px;
  padding: 12px 18px;
  background-color: #f0f0f0;
  border-radius: 18px 18px 18px 0;
  color: #888;
}

.thinking .dots span {
  width: 6px;
  height: 6px;
  background-color: #888;
  border-radius: 50%;
  animation: blink 1.4s infinite both;
}

.thinking .dots span:nth-child(2) {
  animation-delay: 0.2s;
}
.thinking .dots span:nth-child(3) {
  animation-delay: 0.4s;
}

@keyframes blink {
  0% {
    opacity: 0.2;
    transform: scale(0.8);
  }
  20% {
    opacity: 1;
    transform: scale(1.2);
  }
  100% {
    opacity: 0.2;
    transform: scale(0.8);
  }
}
</style>
