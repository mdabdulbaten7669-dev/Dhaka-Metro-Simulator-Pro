import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';

const OUT_DIR = path.resolve('public/audio/pa');
fs.mkdirSync(OUT_DIR, { recursive: true });

if (!process.env.GEMINI_API_KEY) {
  console.error('Missing GEMINI_API_KEY in environment.');
  process.exit(1);
}

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

const FORCE = process.argv.includes('--force');

const STATIONS = [
  { id: 'uttara-north', nameEn: 'Uttara North', spokenBn: 'উত্তরা, উত্তর' },
  { id: 'uttara-center', nameEn: 'Uttara Center', spokenBn: 'উত্তরা, সেন্টার' },
  { id: 'uttara-south', nameEn: 'Uttara South', spokenBn: 'উত্তরা, দক্ষিণ' },
  { id: 'pallabi', nameEn: 'Pallabi', spokenBn: 'পল্লবী' },
  { id: 'mirpur-11', nameEn: 'Mirpur 11', spokenBn: 'মিরপুর, এগারো' },
  { id: 'mirpur-10', nameEn: 'Mirpur 10', spokenBn: 'মিরপুর, দশ' },
  { id: 'kazipara', nameEn: 'Kazipara', spokenBn: 'কাজী পাড়া' },
  { id: 'shewrapara', nameEn: 'Shewrapara', spokenBn: 'শেওড়া পাড়া' },
  { id: 'agargaon', nameEn: 'Agargaon', spokenBn: 'আগারগাঁও' },
  { id: 'bijoy-sarani', nameEn: 'Bijoy Sarani', spokenBn: 'বিজয়, সরণি' },
  { id: 'farmgate', nameEn: 'Farmgate', spokenBn: 'ফার্ম গেট' },
  { id: 'karwan-bazar', nameEn: 'Karwan Bazar', spokenBn: 'কারওয়ান, বাজার' },
  { id: 'shahbagh', nameEn: 'Shahbagh', spokenBn: 'শাহ্‌-বাগ' },
  { id: 'dhaka-university', nameEn: 'Dhaka University', spokenBn: 'ঢাকা, বিশ্ববিদ্যালয়' },
  { id: 'bangladesh-secretariat', nameEn: 'Bangladesh Secretariat', spokenBn: 'বাংলাদেশ, সচিবালয়' },
  { id: 'motijheel', nameEn: 'Motijheel', spokenBn: 'মতিঝিল' },
];

const tasks = [
  {
    file: 'welcome_bn.wav',
    lang: 'bn',
    urgent: false,
    text: 'আসসালামু আলাইকুম। ঢাকা মেট্রোরেলে আপনাকে স্বাগতম। আমাদের গন্তব্য — মতিঝিল। বের হওয়ার সময় আপনার র‍্যাপিড পাস বা এম আর টি পাস পাঞ্চ করবেন।',
  },
  {
    file: 'welcome_en.wav',
    lang: 'en',
    urgent: false,
    text: 'Welcome aboard MRT Line-6 for Motijheel. Tap pass at exit.',
  },
  {
    file: 'door_closing_bn.wav',
    lang: 'bn',
    urgent: true,
    text: 'দরজা বন্ধ হচ্ছে। অনুগ্রহ করে, হলুদ দাগের ভেতরে, নিরাপদে দাঁড়ান।',
  },
  {
    file: 'door_closing_en.wav',
    lang: 'en',
    urgent: true,
    text: 'Doors closing. Stand clear.',
  },
  {
    file: 'ebrake_bn.wav',
    lang: 'bn',
    urgent: true,
    text: 'জরুরি ব্রেক প্রয়োগ করা হয়েছে। দয়া করে শান্ত থাকুন এবং হাতল ধরে দাঁড়ান।',
  },
  {
    file: 'ebrake_en.wav',
    lang: 'en',
    urgent: true,
    text: 'Emergency brake applied.',
  },
  {
    file: 'depot_ready_bn.wav',
    lang: 'bn',
    urgent: false,
    text: 'উত্তরা, দিয়া-বাড়ি ডিপো থেকে মূল লাইনে প্রবেশ করছে। অনুগ্রহ করে, পঁচিশ কিলোমিটার গতিসীমা মেনে চলুন।',
  },
  {
    file: 'depot_ready_en.wav',
    lang: 'en',
    urgent: false,
    text: 'Entering mainline from Diabari Depot.',
  },
];

for (const st of STATIONS) {
  tasks.push({
    file: `next_${st.id}_bn.wav`,
    lang: 'bn',
    urgent: false,
    text: `পরবর্তী স্টেশন — ${st.spokenBn}। দরজা ডান দিকে খুলবে।`,
  });
  tasks.push({
    file: `next_${st.id}_en.wav`,
    lang: 'en',
    urgent: false,
    text: `Next station: ${st.nameEn}.`,
  });
  tasks.push({
    file: `arr_${st.id}_bn.wav`,
    lang: 'bn',
    urgent: false,
    text: `আমরা এখন — ${st.spokenBn} — স্টেশনে পৌঁছাচ্ছি। দরজা ডান দিকে খুলবে। নামার সময় একটু দেখে নামবেন।`,
  });
  tasks.push({
    file: `arr_${st.id}_en.wav`,
    lang: 'en',
    urgent: false,
    text: `Arriving: ${st.nameEn}. Doors right.`,
  });
}

// Terminus announcements for final terminal stations
for (const termId of ['uttara-south', 'mirpur-10', 'farmgate', 'motijheel']) {
  const st = STATIONS.find((s) => s.id === termId);
  if (!st) continue;
  tasks.push({
    file: `terminus_${st.id}_bn.wav`,
    lang: 'bn',
    urgent: false,
    text: `আমরা এখন, শেষ স্টেশন — ${st.spokenBn} — পৌঁছাচ্ছি। নামার সময় নিজের জিনিসপত্র সাথে নিন। ঢাকা মেট্রোরেলে ভ্রমণের জন্য ধন্যবাদ।`,
  });
  tasks.push({
    file: `terminus_${st.id}_en.wav`,
    lang: 'en',
    urgent: false,
    text: `Arriving terminal: ${st.nameEn}. Thank you.`,
  });
}

async function synthesizeOne(task, attempt = 1) {
  const outPath = path.join(OUT_DIR, task.file);
  if (!FORCE && fs.existsSync(outPath) && fs.statSync(outPath).size > 4096) {
    return 'skipped';
  }
  const styleInstruction =
    task.lang === 'bn'
      ? task.urgent
        ? 'Warm, gentle, crystal-clear native young Bangladeshi woman Dhaka Metro Rail PA announcer from Dhaka. Articulate every Bengali word smoothly and reassuringly in standard Dhaka Bengali, studio microphone clarity, never robotic.'
        : 'Warm, sweet, crystal-clear native young Bangladeshi woman Dhaka Metro Rail PA announcer from Dhaka. Pronounce every Dhaka Bengali station name slowly, clearly, and distinctly with gentle pauses before and after the station name. Natural studio broadcast warmth, zero robotic distortion.'
      : task.urgent
        ? 'Warm, clear, reassuring young female rapid transit announcer giving a crisp polite safety notice with clean studio clarity.'
        : 'Warm, poised, friendly young female metro rail announcer delivering a crisp English station tag with clear natural diction and studio warmth.';

  const model = attempt >= 3 ? 'gemini-3.8-flash-lite-tts' : 'gemini-3.8-flash-tts';
  try {
    const interaction = await ai.interactions.create({
      model,
      input: [
        {
          type: 'text',
          text: task.text,
          annotations: [{ type: 'speech_metadata', style: styleInstruction }],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [
          {
            language: task.lang === 'bn' ? 'bn-BD' : 'en-GB',
            voice: 'Kore',
          },
        ],
      },
      store: false,
    });
    const data = interaction.output_audio?.data;
    if (!data) throw new Error('No audio data returned');
    fs.writeFileSync(outPath, Buffer.from(data, 'base64'));
    return 'ok';
  } catch (err) {
    if (attempt < 4) {
      await new Promise((r) => setTimeout(r, 1100 * attempt));
      return synthesizeOne(task, attempt + 1);
    }
    console.warn(`FAIL ${task.file}: ${err?.message || err}`);
    return 'fail';
  }
}

async function main() {
  const manifest = [];
  let idx = 0;
  let okCount = 0;
  let failCount = 0;
  const concurrency = 5;

  const workers = Array.from({ length: concurrency }, async () => {
    while (idx < tasks.length) {
      const current = tasks[idx++];
      const status = await synthesizeOne(current);
      if (status === 'ok' || status === 'skipped') {
        okCount++;
        manifest.push(current.file);
      } else {
        failCount++;
      }
      if ((okCount + failCount) % 10 === 0) {
        console.log(`Progress: ${okCount + failCount}/${tasks.length} (ok=${okCount}, fail=${failCount})`);
      }
    }
  });

  await Promise.all(workers);
  manifest.sort();
  fs.writeFileSync(path.join(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(`DONE: ok=${okCount}, fail=${failCount}, total=${tasks.length}`);
}

main();
