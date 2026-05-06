const https = require('https');
const apiKey = process.env.GEMINI_API_KEY;

const title = "Almost Blue";
const artist = "Chet Baker";

const prompt = `Sen bir müzikolog ve müzik eleştirmenisin. Aşağıdaki şarkının müzikal DNA'sını analiz et.

ŞARKI: "${title}" — ${artist}

SADECE JSON döndür (başka hiçbir şey ekleme):
{
  "energy": <0-10, sakin→coşkulu>,
  "mood": <0-10, hüzünlü→mutlu>,
  "complexity": <0-10, basit→karmaşık>,
  "atmosphere": [<max 3 string: "ethereal","cinematic","intimate","raw","epic","nostalgic","dark","dreamy","peaceful","mysterious">],
  "instruments": [<max 4 string: "piano","cello","electric guitar","drums","synthesizer","trumpet","violin","acoustic guitar","bass">],
  "vocal": <"no-vocal"|"deep-male"|"mid-male"|"female-whisper"|"female-mid"|"choir"|"mixed-gender">,
  "tempo": <"very-slow"|"slow"|"mid"|"uptempo"|"fast">,
  "texture": <"sparse"|"minimal"|"layered"|"wall-of-sound"|"dense">,
  "theme": [<max 2 string: "longing","focus","nostalgia","hope","loss","love","peace","journey","joy","melancholy">],
  "production": <"lo-fi"|"vintage"|"raw"|"polished"|"cinematic">,
  "culturalRoot": <"jazz-tradition"|"western-classical"|"folk"|"electronic"|"soul-rnb"|"rock-alternative"|"hip-hop"|"pop">,
  "confidence": <0-1>
}`;

const data = JSON.stringify({
  contents: [{ parts: [{ text: prompt }] }],
  generationConfig: {
    temperature: 0.3,
    topK: 20,
    topP: 0.85,
    maxOutputTokens: 512,
  },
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
