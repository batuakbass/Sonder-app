const https = require('https');
const apiKey = process.env.GEMINI_API_KEY;

const prompt = `Müzik küratörüsün. Aşağıdaki DNA profiline uygun 6 gerçek sanatçı öner.

KOLEKSİYON: "çalışma"
DNA: enerji=5/10, ruh hali=5/10, tempo=mid, atmosfer=[intimate,focus], enstrüman=[piano,acoustic guitar], vokal=no-vocal, prodüksiyon=polished

Sadece JSON döndür:
{"artists":["Sanatçı1","Sanatçı2","Sanatçı3","Sanatçı4","Sanatçı5","Sanatçı6"],"reason":"Türkçe 1 cümle açıklama."}`;

const data = JSON.stringify({
  contents: [{ parts: [{ text: prompt }] }],
  generationConfig: { temperature: 0.6, maxOutputTokens: 2048 },
});

const options = {
  hostname: 'generativelanguage.googleapis.com',
  path: `/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(data)
  }
};

const req = https.request(options, (res) => {
  let responseData = '';
  res.on('data', (chunk) => { responseData += chunk; });
  res.on('end', () => {
    console.log(`STATUS: ${res.statusCode}`);
    console.log(`BODY: ${responseData}`);
  });
});
req.on('error', (error) => { console.error(error); });
req.write(data);
req.end();
