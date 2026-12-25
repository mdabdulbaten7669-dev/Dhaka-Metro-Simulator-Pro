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

const STATIONS = [
  { id: 'uttara-north', nameEn: 'Uttara North', nameBn: 'উত্তরা উত্তর' },
  { id: 'uttara-center', nameEn: 'Uttara Center', nameBn: 'উত্তরা সেন্টার' },
  { id: 'uttara-south', nameEn: 'Uttara South', nameBn: 'উত্তরা দক্ষিণ' },
  { id: 'pallabi', nameEn: 'Pallabi', nameBn: 'পল্লবী' },
  { id: 'mirpur-11', nameEn: 'Mirpur 11', nameBn: 'মিরপুর ১১' },
  { id: 'mirpur-10', nameEn: 'Mirpur 10', nameBn: 'মিরপুর ১০' },
  { id: 'kazipara', nameEn: 'Kazipara', nameBn: 'কাজীপাড়া' },
  { id: 'shewrapara', nameEn: 'Shewrapara', nameBn: 'শেওড়াপাড়া' },
  { id: 'agargaon', nameEn: 'Agargaon', nameBn: 'আগারগাঁও' },
  { id: 'bijoy-sarani', nameEn: 'Bijoy Sarani', nameBn: 'বিজয় সরণি' },
  { id: 'farmgate', nameEn: 'Farmgate', nameBn: 'ফার্মগেট' },
  { id: 'karwan-bazar', nameEn: 'Karwan Bazar', nameBn: 'কারওয়ান বাজার' },
  { id: 'shahbagh', nameEn: 'Shahbagh', nameBn: 'শাহবাগ' },
  { id: 'dhaka-university', nameEn: 'Dhaka University', nameBn: 'ঢাকা বিশ্ববিদ্যালয়' },
  { id: 'bangladesh-secretariat', nameEn: 'Bangladesh Secretariat', nameBn: 'বাংলাদেশ সচিবালয়' },
  { id: 'motijheel', nameEn: 'Motijheel', nameBn: 'মতিঝিল' },
];

const tasks = [
  {
    file: 'welcome_bn.wav',
    lang: 'bn',
    urgent: false,
    text: 'আসসালামু আলাইকুম। ঢাকা মেট্রোরেল এমআরটি লাইন-৬ এ আপনাকে স্বাগতম। যাত্রা শেষে বের হওয়ার সময় অনুগ্রহ করে আপনার এমআরটি পাস অথবা র‍্যাপিড পাস পাঞ্চ করুন।',
  },
  {
    file: 'welcome_en.wav',
    lang: 'en',
    urgent: false,
    text: 'Good day, and welcome aboard Dhaka Metro Rail, MRT Line-6. Please remember to tap your MRT Pass or Rapid Pass at the exit gates.',
  },
  {
    file: 'door_closing_bn.wav',
    lang: 'bn',
    urgent: true,
    text: 'দরজা বন্ধ হচ্ছে। অনুগ্রহ করে দরজা থেকে নিরাপদ দূরত্ব বজায় রাখুন এবং হলুদ দাগের ভেতরে দাঁড়ান।',
  },
  {
    file: 'door_closing_en.wav',
    lang: 'en',
    urgent: true,
    text: 'Doors closing. Please stand clear of the doors and stay behind the yellow line.',
  },
  {
    file: 'ebrake_bn.wav',
    lang: 'bn',
    urgent: true,
    text: 'জরুরি ব্রেক প্রয়োগ করা হয়েছে। অনুগ্রহ করে শান্ত থাকুন এবং হাতল শক্ত করে ধরে রাখুন।',
  },
  {
    file: 'ebrake_en.wav',
    lang: 'en',
    urgent: true,
    text: 'Attention passengers. The emergency brake has been applied. Please remain calm and hold onto the handrails.',
  },
];

for (const st of STATIONS) {
  tasks.push({
    file: `next_${st.id}_bn.wav`,
    lang: 'bn',
    urgent: false,
    text: `পরবর্তী স্টেশন, ${st.nameBn}। দরজা ডান দিকে খুলবে।`,
  });
  tasks.push({
    file: `next_${st.id}_en.wav`,
    lang: 'en',
    urgent: false,
    text: `The next station is ${st.nameEn}. Doors will open on the right.`,
  });
  tasks.push({
    file: `arr_${st.id}_bn.wav`,
    lang: 'bn',
    urgent: false,
    text: `আমরা এখন ${st.nameBn} স্টেশনে পৌঁছাচ্ছি। দরজা ডান দিকে খুলবে। নামার সময় ট্রেন ও প্ল্যাটফর্মের মধ্যকার ফাঁকা স্থান সম্পর্কে সতর্ক থাকুন।`,
  });
  tasks.push({
    file: `arr_${st.id}_en.wav`,
    lang: 'en',
    urgent: false,
    text: `Now arriving at ${st.nameEn} station. Doors will open on the right. Please mind the gap between the train and the platform.`,
  });
}

async function synthesizeOne(task, attempt = 1) {
  const outPath = path.join(OUT_DIR, task.file);
  if (fs.existsSync(outPath) && fs.statSync(outPath).size > 4096) {
    return 'skipped';
  }
  const styleInstruction =
    task.lang === 'bn'
      ? task.urgent
        ? 'Calm, clear, authoritative female Dhaka Metro Rail public announcement voice in standard Bangladeshi Bengali. Measured, polite, reassuring safety tone.'
        : 'Warm, calm, poised female Dhaka Metro Rail station announcer speaking standard Bangladeshi Bengali. Authentic metro train PA cadence, slight gentle pauses at punctuation, crisp pronunciation.'
      : task.urgent
        ? 'Calm, firm, clear female rapid transit public announcement voice. Measured, polite, reassuring safety cadence like a modern metro train.'
        : 'Poised, warm, articulate female metro rail announcer with clear international transit cadence. Calm, welcoming, measured pace with gentle pauses at punctuation.';

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-3.8-flash-lite-tts',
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
            voice: task.lang === 'bn' ? 'Kore' : 'Zephyr',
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
    if (attempt < 3) {
      await new Promise((r) => setTimeout(r, 1200 * attempt));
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
  const concurrency = 4;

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
