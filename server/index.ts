import { ElevenLabsClient } from '@elevenlabs/elevenlabs-js'
import OpenAI from 'openai'

interface Env {
	OPENAI_API_KEY: string
	ELEVENLABS_API_KEY: string
	SYSTEM_PROMPT?: string
	ALLOWED_ORIGINS: string
}

// CORS headers helper
function corsHeaders(origin: string, allowedOrigins: string): Record<string, string> {
	const origins = (allowedOrigins || '*').split(',')
	const isAllowed = origins.includes(origin) || origins.includes('*')

	return {
		'Access-Control-Allow-Origin': isAllowed ? origin : origins[0],
		'Access-Control-Allow-Methods': 'POST, OPTIONS',
		'Access-Control-Allow-Headers': 'Content-Type',
		'Access-Control-Max-Age': '86400',
	}
}

// Handle OPTIONS preflight
function handleOptions(request: Request, env: Env): Response {
	const origin = request.headers.get('Origin') || ''
	return new Response(null, {
		headers: corsHeaders(origin, env.ALLOWED_ORIGINS),
	})
}

// POST /api/transcribe - Audio to text
async function handleTranscribe(request: Request, env: Env): Promise<Response> {
	try {
		const formData = await request.formData()
		const audioFile = formData.get('file') as unknown as File

		if (!audioFile) {
			return new Response(JSON.stringify({ error: 'No audio file provided' }), {
				status: 400,
				headers: { 'Content-Type': 'application/json' },
			})
		}

		const openai = new OpenAI({ apiKey: env.OPENAI_API_KEY })

		const transcription = await openai.audio.transcriptions.create({
			file: audioFile,
			model: 'gpt-4o-mini-transcribe',
		})

		return new Response(JSON.stringify({ text: transcription.text }), {
			headers: { 'Content-Type': 'application/json' },
		})
	} catch (error: any) {
		console.error('Transcription error:', error)
		return new Response(JSON.stringify({ error: error.message }), {
			status: 500,
			headers: { 'Content-Type': 'application/json' },
		})
	}
}

// POST /api/chat - Get AI response
async function handleChat(request: Request, env: Env): Promise<Response> {
	try {
		const body: { messages?: any[] } = await request.json()
		const { messages } = body

		if (!messages || !Array.isArray(messages)) {
			return new Response(JSON.stringify({ error: 'Invalid messages format' }), {
				status: 400,
				headers: { 'Content-Type': 'application/json' },
			})
		}

		const openai = new OpenAI({ apiKey: env.OPENAI_API_KEY })

		const systemPrompt =
			env.SYSTEM_PROMPT ||
			'You are a friendly and helpful AI assistant. Keep your responses concise and conversational.'

		const completion = await openai.chat.completions.create({
			model: 'gpt-4o-mini',
			messages: [{ role: 'system', content: systemPrompt }, ...messages],
		})

		const response = completion.choices[0]?.message.content || 'I did not understand that.'

		return new Response(JSON.stringify({ response }), {
			headers: { 'Content-Type': 'application/json' },
		})
	} catch (error: any) {
		console.error('Chat error:', error)
		return new Response(JSON.stringify({ error: error.message }), {
			status: 500,
			headers: { 'Content-Type': 'application/json' },
		})
	}
}

// POST /api/tts - Text to speech
async function handleTTS(request: Request, env: Env): Promise<Response> {
	try {
		const body: { text?: string } = await request.json()
		const { text } = body

		if (!text) {
			return new Response(JSON.stringify({ error: 'No text provided' }), {
				status: 400,
				headers: { 'Content-Type': 'application/json' },
			})
		}

		const elevenlabs = new ElevenLabsClient({ apiKey: env.ELEVENLABS_API_KEY })

		const audio = await elevenlabs.textToSpeech.convert('pducE1kVpoGZM2IG3TDp', {
			text,
			modelId: 'eleven_multilingual_v2',
			outputFormat: 'mp3_44100_128',
		})

		// Convert ReadableStream to ArrayBuffer
		const response = new Response(audio)
		const blob = await response.blob()
		const arrayBuffer = await blob.arrayBuffer()

		return new Response(arrayBuffer, {
			headers: {
				'Content-Type': 'audio/mpeg',
			},
		})
	} catch (error: any) {
		console.error('TTS error:', error)
		return new Response(JSON.stringify({ error: error.message }), {
			status: 500,
			headers: { 'Content-Type': 'application/json' },
		})
	}
}

export default {
	async fetch(request: Request, env: Env): Promise<Response> {
		const url = new URL(request.url)
		const origin = request.headers.get('Origin') || ''

		// Handle CORS preflight
		if (request.method === 'OPTIONS') {
			return handleOptions(request, env)
		}

		let response: Response

		// Route requests
		if (url.pathname === '/api/transcribe' && request.method === 'POST') {
			response = await handleTranscribe(request, env)
		} else if (url.pathname === '/api/chat' && request.method === 'POST') {
			response = await handleChat(request, env)
		} else if (url.pathname === '/api/tts' && request.method === 'POST') {
			response = await handleTTS(request, env)
		} else {
			response = new Response('Not Found', { status: 404 })
		}

		// Add CORS headers to response
		const headers = new Headers(response.headers)
		const cors = corsHeaders(origin, env.ALLOWED_ORIGINS)
		Object.entries(cors).forEach(([key, value]) => headers.set(key, value))

		return new Response(response.body, {
			status: response.status,
			statusText: response.statusText,
			headers,
		})
	},
}
