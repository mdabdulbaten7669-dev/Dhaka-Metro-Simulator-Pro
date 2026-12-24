import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Audio TTS requires v1beta (@google/genai >= 2.31.0 / 3.0+).
const audioAi = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

// In-memory LRU-like cache of synthesized WAV buffers keyed by `${lang}:${text}`
const MAX_CACHE_ENTRIES = 160;
const ttsCache = new Map<string, Buffer>();

function setCacheEntry(key: string, buf: Buffer): void {
  if (ttsCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = ttsCache.keys().next().value;
    if (oldestKey !== undefined) {
      ttsCache.delete(oldestKey);
    }
  }
  ttsCache.set(key, buf);
}

const app = express();
app.use(express.json({ limit: '16kb' }));

/**
 * POST /api/announce
 * Synthesizes authentic female Bangla or English Dhaka MRT Line-6 PA announcements.
 * Returns raw audio/wav (24kHz mono 16-bit PCM RIFF) for direct Web Audio API decoding.
 */
app.post('/api/announce', async (req, res) => {
  try {
    const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    const lang = req.body?.lang === 'bn' ? 'bn' : req.body?.lang === 'en' ? 'en' : null;
    const kind = typeof req.body?.kind === 'string' ? req.body.kind : 'next_station';

    if (!rawText || !lang) {
      res.status(400).json({ error: 'Missing valid text or lang (bn|en).' });
      return;
    }
    if (rawText.length > 420) {
      res.status(400).json({ error: 'Announcement text exceeds length limit.' });
      return;
    }

    if (!audioAi) {
      res.status(503).json({ error: 'TTS service not configured.' });
      return;
    }

    const cacheKey = `${lang}:${kind}:${rawText}`;
    const cached = ttsCache.get(cacheKey);
    if (cached) {
      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('X-TTS-Cache', 'HIT');
      res.send(cached);
      return;
    }

    const isUrgent = kind === 'ebrake' || kind === 'door_closing';
    const styleInstruction =
      lang === 'bn'
        ? isUrgent
          ? 'Calm, clear, authoritative female Dhaka Metro Rail public announcement voice in standard Bangladeshi Bengali. Measured, polite, reassuring safety tone.'
          : 'Warm, calm, poised female Dhaka Metro Rail station announcer speaking standard Bangladeshi Bengali. Authentic metro train PA cadence, slight gentle pauses at punctuation, crisp pronunciation.'
        : isUrgent
          ? 'Calm, firm, clear female rapid transit public announcement voice. Measured, polite, reassuring safety cadence like a modern metro train.'
          : 'Poised, warm, articulate female metro rail announcer with clear international transit cadence. Calm, welcoming, measured pace with gentle pauses at punctuation.';

    // Use two authentic natural female voices: Kore for Bangla, Zephyr for English.
    const voice = lang === 'bn' ? 'Kore' : 'Zephyr';
    const bcp47 = lang === 'bn' ? 'bn-BD' : 'en-GB';

    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.8-flash-lite-tts',
      input: [
        {
          type: 'text',
          text: rawText,
          annotations: [
            {
              type: 'speech_metadata',
              style: styleInstruction,
            },
          ],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [
          {
            language: bcp47,
            voice,
          },
        ],
      },
      store: false,
    });

    const audio = interaction.output_audio;
    if (!audio?.data) {
      res.status(502).json({ error: 'Upstream TTS returned no audio data.' });
      return;
    }

    const wavBuffer = Buffer.from(audio.data, 'base64');
    setCacheEntry(cacheKey, wavBuffer);

    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('X-TTS-Cache', 'MISS');
    res.send(wavBuffer);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'TTS generation failed';
    console.error('[api/announce]', message);
    res.status(502).json({ error: 'Announcement synthesis unavailable.' });
  }
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, ttsAvailable: Boolean(audioAi) });
});

async function startServer(): Promise<void> {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Dhaka Metro Simulator server running at http://localhost:${PORT}`);
  });
}

void startServer();
