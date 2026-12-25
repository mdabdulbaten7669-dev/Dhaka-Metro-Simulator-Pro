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

// Persistent /tmp + in-memory cache of synthesized WAV buffers keyed by `${lang}:${kind}:${text}`
const CACHE_DIR = '/tmp/dhaka-metro-pa-cache';
try {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
} catch {
  // Ignore if /tmp is unavailable
}

const MAX_CACHE_ENTRIES = 200;
const ttsCache = new Map<string, Buffer>();

function getSafeCacheFilename(key: string): string {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return path.join(CACHE_DIR, `pa_${(hash >>> 0).toString(16)}.wav`);
}

function getCacheEntry(key: string): Buffer | null {
  const mem = ttsCache.get(key);
  if (mem) return mem;
  try {
    const file = getSafeCacheFilename(key);
    if (fs.existsSync(file)) {
      const buf = fs.readFileSync(file);
      if (buf.length > 64) {
        setCacheEntry(key, buf, false);
        return buf;
      }
    }
  } catch {
    // ignore disk read errors
  }
  return null;
}

function setCacheEntry(key: string, buf: Buffer, writeDisk = true): void {
  if (ttsCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = ttsCache.keys().next().value;
    if (oldestKey !== undefined) {
      ttsCache.delete(oldestKey);
    }
  }
  ttsCache.set(key, buf);
  if (writeDisk) {
    try {
      fs.writeFileSync(getSafeCacheFilename(key), buf);
    } catch {
      // ignore disk write errors
    }
  }
}

const app = express();
app.use(express.json({ limit: '16kb' }));

async function synthesizeWithGeminiTts(
  text: string,
  lang: 'bn' | 'en',
  styleInstruction: string
): Promise<Buffer | null> {
  if (!audioAi) return null;
  // Use consistent warm female voice 'Kore' across both Bangla & English announcements
  const voice = 'Kore';
  const bcp47 = lang === 'bn' ? 'bn-BD' : 'en-GB';
  const models = ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'];

  for (const model of models) {
    try {
      const interaction = await audioAi.interactions.create({
        model,
        input: [
          {
            type: 'text',
            text,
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
      if (audio?.data) {
        return Buffer.from(audio.data, 'base64');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[api/announce:${model}]`, msg);
    }
  }
  return null;
}

/**
 * POST /api/announce
 * Synthesizes authentic, warm & natural Bangladeshi female Bangla + English
 * Dhaka MRT Line-6 PA announcements. Returns raw audio/wav (24kHz mono PCM RIFF).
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

    const cacheKey = `v3:${lang}:${kind}:${rawText}`;
    const cached = getCacheEntry(cacheKey);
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
          ? 'Warm, gentle, crystal-clear native young Bangladeshi woman Dhaka Metro Rail PA announcer from Dhaka. Articulate every Bengali word smoothly and reassuringly in standard Dhaka Bengali, with natural studio microphone clarity and never robotic.'
          : 'Warm, sweet, crystal-clear native young Bangladeshi woman Dhaka Metro Rail PA announcer from Dhaka. Pronounce every Dhaka Bengali station name slowly, clearly, and distinctly with gentle pauses before and after the station name. Natural studio broadcast warmth, zero robotic distortion.'
        : isUrgent
          ? 'Warm, clear, reassuring young female rapid transit announcer giving a crisp polite safety notice with clean studio clarity.'
          : 'Warm, poised, friendly young female metro rail announcer delivering a crisp English station tag with clear natural diction and studio warmth.';

    const wavBuffer = await synthesizeWithGeminiTts(rawText, lang, styleInstruction);
    if (!wavBuffer) {
      res.status(502).json({ error: 'Upstream TTS returned no audio data.' });
      return;
    }

    setCacheEntry(cacheKey, wavBuffer, true);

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
